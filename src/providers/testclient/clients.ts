import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, uptime } from 'node:os';
import { join } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { type BasePlatformOptions, runEnterprise } from '../platform/infobase.js';

export const DEFAULT_TESTCLIENT_PORT = 48111;
const PORT_SCAN_RANGE = 200;
const RESERVATION_MS = 60_000;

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

/**
 * Guards against PID reuse: a record older than the last boot is dead, and on Linux the process must
 * still have the arguments it was started with.
 */
export function isRecordedProcess(
  record: { readonly pid: number; readonly startedAt: string },
  expectedArgs: readonly string[],
): boolean {
  const bootedAt = Date.now() - uptime() * 1000;
  if (Date.parse(record.startedAt) < bootedAt - 60_000) return false;
  try {
    process.kill(record.pid, 0);
  } catch {
    return false;
  }
  if (process.platform !== 'linux') return true;
  try {
    // A detached child nobody waits for stays a zombie: it answers kill(pid, 0) but has exited.
    const stat = readFileSync(`/proc/${record.pid}/stat`, 'utf8');
    if (stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z')) return false;
    const cmdline = readFileSync(`/proc/${record.pid}/cmdline`, 'utf8');
    // Empty while a launcher script (the nix 1cv8c wrapper) execs the real binary: still the same process.
    if (cmdline === '') return true;
    const args = cmdline.split('\0');
    return expectedArgs.every((arg) => args.includes(arg));
  } catch {
    return false;
  }
}

const isOurClient = (client: TestClientInfo) => isRecordedProcess(client, ['/TESTCLIENT', '-TPort', String(client.port)]);

/** Ends a process started by this toolkit and waits until it is gone. */
export async function terminateProcess(pid: number, isRunning: () => boolean): Promise<void> {
  try {
    process.kill(pid, 'SIGTERM');
    const deadline = Date.now() + 5000;
    while (isRunning()) {
      if (Date.now() > deadline) {
        process.kill(pid, 'SIGKILL');
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== 'ESRCH') throw cause;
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

function canListen(port: number, host?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** Windows lets a dual-stack socket take a port that 1C already listens on, so IPv4 is checked separately. */
export async function isPortFree(port: number): Promise<boolean> {
  return (await canListen(port)) && (await canListen(port, '0.0.0.0'));
}

const reservationPath = (port: number) => join(cacheDir('clients'), `${port}.starting`);
const releasePort = (port: number) => rmSync(reservationPath(port), { force: true });

/** A client takes seconds to open its port; until then the reservation keeps parallel starts off it. */
function reservePort(port: number): boolean {
  const path = reservationPath(port);
  try {
    if (Date.now() - statSync(path).mtimeMs > RESERVATION_MS) rmSync(path, { force: true });
  } catch {
    // not reserved
  }
  if (listTestClients().some((c) => c.port === port)) return false;
  try {
    writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

async function takePort(port: number): Promise<boolean> {
  if (!reservePort(port)) return false;
  if (await isPortFree(port)) return true;
  releasePort(port);
  return false;
}

async function pickPort(requested?: number): Promise<Result<number>> {
  if (requested !== undefined) {
    if (await takePort(requested)) return ok(requested);
    return err('INVALID_INPUT', `Port ${requested} is already in use.`, {
      remediation: 'Stop the process on that port (tc_status / tc_stop), choose another port, or omit "port".',
    });
  }
  for (let port = DEFAULT_TESTCLIENT_PORT; port < DEFAULT_TESTCLIENT_PORT + PORT_SCAN_RANGE; port++) {
    if (await takePort(port)) return ok(port);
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

const clientLogPath = (port: number) => join(cacheDir('clients'), `${port}.log`);

/** The error for a client that closed during the start, with the reason 1C wrote to its log. */
export function clientExited(port: number, pid: number): Result<never> {
  const path = clientLogPath(port);
  const log = existsSync(path) ? readFileSync(path, 'utf8').replace(/^\uFEFF/, '').trim() : '';
  return err('EXECUTION_FAILED', `TestClient exited before it started listening: ${log || 'no 1C log output'}`, {
    details: { pid, port },
    remediation: 'Check credentials, 1C license, that no Designer locks the infobase, and that DISPLAY is available.',
  });
}

export async function startTestClient(
  options: BasePlatformOptions & { readonly port?: number; readonly readyTimeoutMs?: number; readonly params?: string },
): Promise<Result<TestClientInfo & { readonly ready: boolean }>> {
  const portRes = await pickPort(options.port);
  if (!portRes.ok) return portRes;
  const port = portRes.value;

  rmSync(clientLogPath(port), { force: true });
  const res = await runEnterprise({ ...options, testClient: true, testClientPort: port, detach: true, logFile: clientLogPath(port) });
  const pid = res.ok ? res.value.pid : undefined;
  if (!pid) {
    releasePort(port);
    return res.ok ? err('EXECUTION_FAILED', 'TestClient process has no PID.') : res;
  }

  const client: TestClientInfo = {
    pid,
    port,
    startedAt: new Date().toISOString(),
    ...(options.db ? { infobase: options.db.id } : {}),
  };
  // From here on the record of the live process holds the port.
  writeFileSync(recordPath(port), JSON.stringify(client), { encoding: 'utf8', mode: 0o600 });
  releasePort(port);

  // Other platforms have no cheap listener table; there connecting the manager shows that the client is up.
  if (process.platform !== 'linux') return ok({ ...client, ready: false });

  const deadline = Date.now() + (options.readyTimeoutMs ?? 60_000);
  while (Date.now() < deadline) {
    if (isListening(port)) return ok({ ...client, ready: true });
    try {
      process.kill(pid, 0);
    } catch {
      rmSync(recordPath(port), { force: true });
      return clientExited(port, pid);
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
    await terminateProcess(client.pid, () => isOurClient(client));
  } catch (cause) {
    return err('EXECUTION_FAILED', `Failed to stop TestClient on port ${port}`, { cause });
  }
  rmSync(recordPath(port), { force: true });
  try {
    rmSync(clientLogPath(port), { force: true });
  } catch {
    // Windows may hold the log for a moment; the next start on the port removes it.
  }
  return ok({ ...client, stopped: true });
}
