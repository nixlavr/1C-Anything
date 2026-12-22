import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  linkSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Result, buildConnectionString, err, ok } from '../../domain/index.js';
import { type BasePlatformOptions, buildEpf, connectionArg, runEnterprise } from '../platform/infobase.js';
import { cacheDir, clientExited, isRecordedProcess, listTestClients, terminateProcess } from './clients.js';
import { type TestRunReport, readJsonFile } from './report.js';

/**
 * A TestManager that stays open between calls. Starting 1C takes tens of seconds, a UI action takes
 * milliseconds, so every command for a TestClient goes to one running manager.
 *
 * Protocol: the caller puts request-N.json into the session directory, the manager answers with
 * response-N.json and rewrites it after every step; "finished" marks the last write.
 */
export interface ManagerSession {
  readonly pid: number;
  readonly port: number;
  readonly startedAt: string;
  readonly dir: string;
  readonly epfPath: string;
  /** Infobase and user the manager is logged in to (hash: the record holds no connection details). */
  readonly target?: string;
  /** The TestClient this toolkit started on the port; the manager is useless once it is gone. */
  readonly clientPid?: number;
}

type SessionReport = TestRunReport & { readonly finished?: boolean };

// A large configuration opens slowly for the first time, and a person may have to confirm the 1C security warning.
const FORM_OPEN_TIMEOUT_MS = 120_000;
const CONNECT_TIMEOUT_SEC = 90;
const IDLE_TIMEOUT_SEC = 1800;
const POLL_MS = 30;

const SECURITY_WARNING_HINT =
  'A window blocks the start: usually the 1C security warning about external data processors. ' +
  'Ask the infobase owner to clear "Защита от опасных действий" for the test user (Конфигуратор → Администрирование → Пользователи), ' +
  'or to allow this infobase in conf.cfg via DisableUnsafeActionProtection. A login window means wrong or missing credentials; ' +
  '"непредвиденная ошибка" means the TestManager module does not compile.';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function resolveTestManagerSourceDir(): string {
  // Same depth from src/providers/testclient and dist/providers/testclient.
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'runtime', 'test-manager');
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

/** Path of the EPF for the current sources: one file per source revision. */
function testManagerEpfPath(): string {
  const sourceDir = resolveTestManagerSourceDir();
  const hash = createHash('sha256');
  for (const file of listFiles(sourceDir).sort()) {
    hash.update(relative(sourceDir, file));
    hash.update(readFileSync(file));
  }
  return join(cacheDir('epf'), `TestManager-${hash.digest('hex').slice(0, 16)}.epf`);
}

/** Builds TestManager.epf once per source revision; later runs reuse the cached file. */
export async function ensureTestManagerEpf(
  options: BasePlatformOptions,
): Promise<Result<{ readonly epfPath: string; readonly built: boolean }>> {
  const rootXml = join(resolveTestManagerSourceDir(), 'TestManager.xml');
  if (!existsSync(rootXml)) {
    return err('NOT_FOUND', `TestManager sources not found: ${rootXml}`);
  }
  const epfPath = testManagerEpfPath();
  if (existsSync(epfPath)) return ok({ epfPath, built: false });

  // Build aside and rename, so a parallel or interrupted run never sees a half-written EPF.
  const buildDir = mkdtempSync(join(cacheDir('epf'), 'build-'));
  try {
    const outputPath = join(buildDir, 'TestManager.epf');
    const res = await buildEpf({ ...options, xmlPath: rootXml, outputPath });
    if (!res.ok) return res;
    if (res.value.exitCode !== 0 || !existsSync(outputPath)) {
      return err('EXECUTION_FAILED', 'Failed to build TestManager.epf', {
        details: { exitCode: res.value.exitCode, log: res.value.logOutput, stderr: res.value.stderr },
        remediation: 'Building needs Designer access to the infobase: close other Designer sessions and check credentials.',
      });
    }
    renameSync(outputPath, epfPath);
    // Builds of older sources are never used again.
    for (const old of readdirSync(dirname(epfPath))) {
      if (/^TestManager-[0-9a-f]+\.epf$/.test(old) && join(dirname(epfPath), old) !== epfPath) {
        try {
          rmSync(join(dirname(epfPath), old), { force: true });
        } catch {
          // Windows keeps the file locked while an older manager is running.
        }
      }
    }
    return ok({ epfPath, built: true });
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
}

const recordPath = (port: number) => join(cacheDir('managers'), `${port}.json`);

const isAlive = (session: ManagerSession) => isRecordedProcess(session, ['/TESTMANAGER']);

function forget(session: ManagerSession): void {
  if (readJsonFile<ManagerSession>(recordPath(session.port))?.pid === session.pid) {
    rmSync(recordPath(session.port), { force: true });
  }
  try {
    rmSync(session.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // The 1C log may stay locked for a moment after the exit; it holds no secrets.
  }
}

/** Live managers started by this toolkit; records of the dead ones are dropped. */
export function listManagerSessions(): ManagerSession[] {
  const alive: ManagerSession[] = [];
  for (const file of readdirSync(cacheDir('managers')).filter((f) => /^\d+\.json$/.test(f))) {
    const session = readJsonFile<ManagerSession>(join(cacheDir('managers'), file));
    if (!session) continue;
    if (isAlive(session)) alive.push(session);
    else forget(session);
  }
  return alive.sort((a, b) => a.port - b.port);
}

export const findManagerSession = (port: number) => listManagerSessions().find((s) => s.port === port);

function writeAside(dir: string, content: unknown): string {
  const path = join(dir, `new-${process.pid}-${Math.random().toString(36).slice(2, 10)}`);
  writeFileSync(path, JSON.stringify(content), { encoding: 'utf8', mode: 0o600 });
  return path;
}

/** Takes the next free number. link() fails if the name exists, so parallel callers never share a number. */
function submit(session: ManagerSession, request: unknown): number {
  const temp = writeAside(session.dir, request);
  try {
    const numbers = readdirSync(session.dir).map((f) => Number(/^request-(\d+)\.json$/.exec(f)?.[1] ?? 0));
    for (let n = Math.max(0, ...numbers) + 1; ; n++) {
      try {
        linkSync(temp, join(session.dir, `request-${n}.json`));
        return n;
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause;
      }
    }
  } finally {
    rmSync(temp, { force: true });
  }
}

/** The request file stays as the number marker; its content (typed values) does not. */
function blankRequest(session: ManagerSession, n: number): void {
  let temp: string | undefined;
  try {
    temp = writeAside(session.dir, { scenarios: [] });
    renameSync(temp, join(session.dir, `request-${n}.json`));
  } catch {
    // The manager is stopping and its directory is being removed, or the file is being read.
    if (temp) rmSync(temp, { force: true });
  }
}

/** Sends scenarios to a running manager and waits for the report. */
export async function sendToManager(
  session: ManagerSession,
  scenarios: readonly unknown[],
  timeoutMs: number,
): Promise<Result<TestRunReport>> {
  let n: number;
  try {
    n = submit(session, { scenarios });
  } catch (cause) {
    return err('EXECUTION_FAILED', 'TestManager session is gone.', { cause, remediation: 'Repeat the call: a new manager is started.' });
  }
  const responsePath = join(session.dir, `response-${n}.json`);
  const queuedAt = Date.now();
  let startedAt: number | undefined;
  let last: SessionReport | undefined;

  for (;;) {
    // Checked before reading: a manager that answered and exited must not be reported as lost.
    const alive = isAlive(session);
    last = readJsonFile<SessionReport>(responsePath) ?? last;
    if (last?.finished) {
      const { finished: _finished, ...report } = last;
      blankRequest(session, n);
      rmSync(responsePath, { force: true });
      return ok(report);
    }
    if (!alive) {
      forget(session);
      return err('EXECUTION_FAILED', 'TestManager was closed before the plan finished.', { details: { report: last } });
    }
    if (startedAt === undefined && existsSync(responsePath)) startedAt = Date.now();
    if (startedAt === undefined && Date.now() - queuedAt > timeoutMs) {
      blankRequest(session, n);
      return err('TIMEOUT', `TestManager is busy with another call for more than ${timeoutMs}ms.`, {
        remediation: `Wait for the other call, or restart the client with tc_stop (port ${session.port}) and tc_start.`,
      });
    }
    if (startedAt !== undefined && Date.now() - startedAt > timeoutMs) {
      // The step hangs inside 1C: only ending the process frees the client for the next manager.
      await stopManager(session, { force: true });
      return err('TIMEOUT', `TestManager was interrupted: the plan did not finish in ${timeoutMs}ms`, { details: { report: last } });
    }
    await sleep(POLL_MS);
  }
}

/** Asks the manager to disconnect and exit; kills it when it does not react. */
export async function stopManager(session: ManagerSession, options: { readonly force?: boolean } = {}): Promise<void> {
  if (!options.force && isAlive(session)) {
    try {
      submit(session, { stop: true });
      const deadline = Date.now() + 5000;
      while (isAlive(session) && Date.now() < deadline) await sleep(50);
    } catch {
      // No session directory: nothing to ask, end the process.
    }
  }
  if (isAlive(session)) await terminateProcess(session.pid, () => isAlive(session));
  forget(session);
}

function targetKey(options: BasePlatformOptions): string | undefined {
  const connection = options.ibConnection ?? (options.db ? buildConnectionString(options.db) : undefined);
  if (!connection) return undefined;
  const user = options.user ?? options.db?.user ?? '';
  const infobase = connectionArg(connection).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return createHash('sha256').update(`${infobase}\n${user}`).digest('hex');
}

/** One start per port at a time, across processes: a TestClient accepts a single manager. */
async function withStartLock<T>(port: number, action: () => Promise<Result<T>>): Promise<Result<T>> {
  const path = join(cacheDir('managers'), `${port}.lock`);
  const maxAgeMs = FORM_OPEN_TIMEOUT_MS + CONNECT_TIMEOUT_SEC * 1000 + 300_000;
  const deadline = Date.now() + maxAgeMs;
  for (;;) {
    try {
      const fd = openSync(path, 'wx', 0o600);
      writeSync(fd, String(process.pid));
      closeSync(fd);
      break;
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST' && code !== 'EPERM') throw cause;
    }
    let abandoned = false;
    try {
      const owner = Number(readFileSync(path, 'utf8'));
      if (owner) process.kill(owner, 0);
      abandoned = Date.now() - statSync(path).mtimeMs > maxAgeMs;
    } catch (cause) {
      abandoned = (cause as NodeJS.ErrnoException).code === 'ESRCH';
    }
    if (abandoned) rmSync(path, { force: true });
    else if (Date.now() > deadline) return err('TIMEOUT', `Another process is starting a TestManager for port ${port}.`);
    else await sleep(200);
  }
  try {
    return await action();
  } finally {
    rmSync(path, { force: true });
  }
}

interface ReadyState {
  readonly connected: boolean;
  readonly error?: string;
}

async function startManager(options: BasePlatformOptions, port: number): Promise<Result<ManagerSession>> {
  const { timeoutMs: _timeoutMs, ...base } = options;
  const epf = await ensureTestManagerEpf(base);
  if (!epf.ok) return epf;

  const dir = mkdtempSync(join(cacheDir('sessions'), `${port}-`));
  const logFile = join(dir, '1c.log');
  writeFileSync(
    join(dir, 'session.json'),
    JSON.stringify({ port, connectTimeoutSec: CONNECT_TIMEOUT_SEC, idleTimeoutSec: IDLE_TIMEOUT_SEC }),
    { encoding: 'utf8', mode: 0o600 },
  );
  const run = await runEnterprise({
    ...base,
    testManager: true,
    execute: epf.value.epfPath,
    params: dir,
    detach: true,
    logFile,
  });
  if (!run.ok || !run.value.pid) {
    rmSync(dir, { recursive: true, force: true });
    return run.ok ? err('EXECUTION_FAILED', 'TestManager process has no PID.') : run;
  }

  const session: ManagerSession = {
    pid: run.value.pid,
    port,
    startedAt: new Date().toISOString(),
    dir,
    epfPath: epf.value.epfPath,
    target: targetKey(base),
    clientPid: listTestClients().find((c) => c.port === port)?.pid,
  };
  writeFileSync(recordPath(port), JSON.stringify(session), { encoding: 'utf8', mode: 0o600 });

  const readyPath = join(dir, 'ready.json');
  const openDeadline = Date.now() + FORM_OPEN_TIMEOUT_MS;
  let connectDeadline: number | undefined;
  for (;;) {
    const alive = isAlive(session);
    const ready = readJsonFile<ReadyState>(readyPath);
    if (ready?.connected) return ok(session);
    if (ready?.error) {
      await stopManager(session, { force: true });
      return err('EXECUTION_FAILED', `TestManager could not connect to TestClient on port ${port}: ${ready.error}`);
    }
    if (!alive) {
      const log = existsSync(logFile) ? readFileSync(logFile, 'utf8').replace(/^\uFEFF/, '').trim() : '';
      forget(session);
      return err('EXECUTION_FAILED', `TestManager exited before it was ready: ${log || 'no 1C log output'}`, {
        remediation: 'Check credentials, 1C license, and that the user may open external data processors.',
      });
    }
    if (session.clientPid && !listTestClients().some((c) => c.pid === session.clientPid)) {
      await stopManager(session, { force: true });
      return clientExited(port, session.clientPid);
    }
    if (ready) connectDeadline ??= Date.now() + (CONNECT_TIMEOUT_SEC + 15) * 1000;
    if (Date.now() > (connectDeadline ?? openDeadline)) {
      await stopManager(session, { force: true });
      return connectDeadline
        ? err('TIMEOUT', `TestManager did not connect to TestClient on port ${port} in ${CONNECT_TIMEOUT_SEC}s`)
        : err('TIMEOUT', `TestManager did not start in ${FORM_OPEN_TIMEOUT_MS / 1000}s`, { remediation: SECURITY_WARNING_HINT });
    }
    await sleep(100);
  }
}

function reusable(session: ManagerSession | undefined, options: BasePlatformOptions): session is ManagerSession {
  if (!session) return false;
  const client = listTestClients().find((c) => c.port === session.port);
  const target = targetKey(options);
  return (
    session.clientPid === client?.pid && session.epfPath === testManagerEpfPath() && (target === undefined || target === session.target)
  );
}

/**
 * Returns the running manager of the client on the port, or starts one. Without an infobase in the options
 * the running manager is used as it is; with another infobase or user it is replaced.
 */
export async function openManager(
  options: BasePlatformOptions,
  port: number,
): Promise<Result<ManagerSession>> {
  const current = findManagerSession(port);
  if (reusable(current, options)) return ok(current);
  return withStartLock(port, async () => {
    const session = findManagerSession(port);
    if (reusable(session, options)) return ok(session);
    if (session) await stopManager(session);
    return startManager(options, port);
  });
}
