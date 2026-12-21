import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { type BasePlatformOptions, runEnterprise } from '../platform/infobase.js';

export const DEFAULT_TESTCLIENT_PORT = 48111;
const PORT_SCAN_RANGE = 200;

export interface TestClientInfo {
  readonly pid: number;
  readonly port: number;
  readonly startedAt: string;
  readonly infobase?: string;
}

/** Per-user cache: the built EPF is executed by 1C, so it must not live in a world-writable directory. */
export function cacheDir(...segments: string[]): string {
  const base =
    process.env.XDG_CACHE_HOME ||
    (process.platform === 'win32' ? process.env.LOCALAPPDATA : undefined) ||
    join(homedir(), '.cache');
  const dir = join(base, '1c-anything', 'testclient', ...segments);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

const recordPath = (port: number) => join(cacheDir('clients'), `${port}.json`);

/** Guards against PID reuse: on Linux the process must still be a TestClient on the recorded port. */
function isOurClient(client: TestClientInfo): boolean {
  try {
    process.kill(client.pid, 0);
  } catch {
    return false;
  }
  if (process.platform !== 'linux') return true;
  try {
    const args = readFileSync(`/proc/${client.pid}/cmdline`, 'utf8').split('\0');
    return args.includes('/TESTCLIENT') && args[args.indexOf('-TPort') + 1] === String(client.port);
  } catch {
    return false;
  }
}

/** Lists live TestClients started by this toolkit and forgets the dead ones. */
export function listTestClients(): TestClientInfo[] {
  const dir = cacheDir('clients');
  const alive: TestClientInfo[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const path = join(dir, file);
    try {
      const client = JSON.parse(readFileSync(path, 'utf8')) as TestClientInfo;
      if (isOurClient(client)) {
        alive.push(client);
        continue;
      }
    } catch {
      // unreadable record: drop it below
    }
    rmSync(path, { force: true });
  }
  return alive.sort((a, b) => a.port - b.port);
}

export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

async function pickPort(requested?: number): Promise<Result<number>> {
  if (requested !== undefined) {
    if (await isPortFree(requested)) return ok(requested);
    return err('INVALID_INPUT', `Port ${requested} is already in use.`, {
      remediation: 'Stop the process on that port (tc_status / tc_stop), choose another port, or omit "port".',
    });
  }
  for (let port = DEFAULT_TESTCLIENT_PORT; port < DEFAULT_TESTCLIENT_PORT + PORT_SCAN_RANGE; port++) {
    if (await isPortFree(port)) return ok(port);
  }
  return err('EXECUTION_FAILED', `No free TestClient port in ${DEFAULT_TESTCLIENT_PORT}+${PORT_SCAN_RANGE}.`);
}

/** Reads the listener table instead of connecting: a probe connection would take the TestClient's only manager slot. */
function isListening(port: number): boolean {
  const hex = port.toString(16).toUpperCase().padStart(4, '0');
  return ['/proc/net/tcp', '/proc/net/tcp6'].some(
    (file) =>
      existsSync(file) &&
      readFileSync(file, 'utf8')
        .split('\n')
        .some((line) => {
          const cols = line.trim().split(/\s+/);
          return cols[3] === '0A' && cols[1]?.endsWith(`:${hex}`);
        }),
  );
}

export async function startTestClient(
  options: BasePlatformOptions & { readonly port?: number; readonly readyTimeoutMs?: number },
): Promise<Result<TestClientInfo & { readonly ready: boolean }>> {
  const portRes = await pickPort(options.port);
  if (!portRes.ok) return portRes;
  const port = portRes.value;

  const res = await runEnterprise({ ...options, testClient: true, testClientPort: port, detach: true });
  if (!res.ok) return res;
  const pid = res.value.pid;
  if (!pid) return err('EXECUTION_FAILED', 'TestClient process has no PID.');

  const client: TestClientInfo = {
    pid,
    port,
    startedAt: new Date().toISOString(),
    ...(options.db ? { infobase: options.db.id } : {}),
  };
  writeFileSync(recordPath(port), JSON.stringify(client), { encoding: 'utf8', mode: 0o600 });

  // Other platforms have no cheap listener table; there the manager's own connect retries cover startup.
  if (process.platform !== 'linux') return ok({ ...client, ready: false });

  const deadline = Date.now() + (options.readyTimeoutMs ?? 60_000);
  while (Date.now() < deadline) {
    if (isListening(port)) return ok({ ...client, ready: true });
    try {
      process.kill(pid, 0);
    } catch {
      rmSync(recordPath(port), { force: true });
      return err('EXECUTION_FAILED', 'TestClient exited before it started listening.', {
        details: { pid, port },
        remediation: 'Check credentials, 1C license, that no Designer locks the infobase, and that DISPLAY is available.',
      });
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  await stopTestClient(port);
  return err('TIMEOUT', `TestClient did not open port ${port} in time.`, { details: { pid, port } });
}

/** Stops a TestClient by port. Only processes started by this toolkit can be stopped. */
export async function stopTestClient(port: number): Promise<Result<TestClientInfo & { readonly stopped: boolean }>> {
  const client = listTestClients().find((c) => c.port === port);
  if (!client) {
    return err('NOT_FOUND', `No running TestClient started by 1c-anything on port ${port}.`, {
      details: { running: listTestClients() },
    });
  }
  try {
    process.kill(client.pid, 'SIGTERM');
    const deadline = Date.now() + 5000;
    while (isOurClient(client)) {
      if (Date.now() > deadline) {
        process.kill(client.pid, 'SIGKILL');
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ESRCH') {
      return err('EXECUTION_FAILED', `Failed to stop TestClient on port ${port}`, { cause });
    }
  }
  rmSync(recordPath(port), { force: true });
  return ok({ ...client, stopped: true });
}
