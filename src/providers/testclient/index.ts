import { type Result, err, ok } from '../../domain/index.js';
import { type BasePlatformOptions } from '../platform/infobase.js';
import { type TestClientInfo, listTestClients, startTestClient, stopTestClient } from './clients.js';
import { type TestPlan } from './feature.js';
import { findManagerSession, openManager, sendToManager, stopManager } from './manager.js';
import { type TestRunReport, summarizeReport } from './report.js';

export * from './clients.js';
export * from './feature.js';
export * from './manager.js';
export * from './report.js';

export interface TestRunOutcome {
  readonly summary: ReturnType<typeof summarizeReport>;
  readonly report: TestRunReport;
  readonly client: { readonly port: number; readonly pid?: number; readonly startedHere: boolean; readonly stopped: boolean };
}

interface TargetClient {
  readonly port?: number;
  readonly startClient?: boolean;
}

/** Without an explicit choice a port of a running client means that client: a new one could not take the port. */
const attaches = ({ port, startClient }: TargetClient) =>
  startClient === undefined ? port !== undefined && listTestClients().some((c) => c.port === port) : !startClient;

/** Picks the client to attach to when the caller does not want a fresh one. */
function resolveExistingClient(port?: number): Result<{ port: number; pid?: number }> {
  const running = listTestClients();
  if (port !== undefined) return ok(running.find((c) => c.port === port) ?? { port });
  if (running.length === 1) return ok(running[0]);
  return err(
    running.length === 0 ? 'NOT_FOUND' : 'INVALID_INPUT',
    running.length === 0 ? 'No running TestClient to attach to.' : 'Several TestClients are running; specify "port".',
    { details: { running }, remediation: 'Call tc_start first, or set startClient=true.' },
  );
}

/** True when the call goes to a client whose manager is already running. */
export function hasManagerFor(target: TargetClient): boolean {
  if (!attaches(target)) return false;
  const client = resolveExistingClient(target.port);
  return client.ok && findManagerSession(client.value.port) !== undefined;
}

export interface TestSessionOptions extends BasePlatformOptions {
  readonly port?: number;
  /** Start the manager too. Off by default with startupDialogs: a person may take any time to log in. */
  readonly manager?: boolean;
  /** Launch parameter (/C) of the client. */
  readonly params?: string;
  /** Let the client show the login, password change and licence windows; without them 1C exits instead. */
  readonly startupDialogs?: boolean;
  /** Infobase user of the manager when it differs from the user of the client. */
  readonly managerUser?: string;
  readonly managerPassword?: string;
}

/** The password of the client's user must not be tried for another user. */
export function managerCredentials(options: TestSessionOptions): Pick<BasePlatformOptions, 'user' | 'password'> {
  const { user, password, db, managerUser, managerPassword } = options;
  if (managerUser === undefined) return { user, password: managerPassword ?? password };
  return { user: managerUser, password: managerPassword ?? (managerUser === db?.user ? db.password : '') };
}

/** Starts a client and, unless told otherwise, the manager that later calls reuse. */
export async function startTestSession(
  options: TestSessionOptions,
): Promise<Result<TestClientInfo & { readonly ready: boolean; readonly manager?: { readonly pid: number } }>> {
  const { port, params, startupDialogs = false, manager = !startupDialogs, managerUser, managerPassword, timeoutMs, ...base } = options;
  const client = await startTestClient({ ...base, port, params, disableStartupDialogs: !startupDialogs, readyTimeoutMs: timeoutMs });
  if (!client.ok || !manager) return client;
  const opened = await openManager({ ...base, ...managerCredentials(options) }, client.value.port);
  if (opened.ok) return ok({ ...client.value, ready: true, manager: { pid: opened.value.pid } });
  await stopTestClient(client.value.port);
  return opened;
}

/** Stops the manager and the client on the port. */
export async function stopTestSession(port: number) {
  const session = findManagerSession(port);
  if (session) await stopManager(session);
  const client = await stopTestClient(port);
  // The manager may have been connected to a client started by someone else: that client stays.
  if (!client.ok && session && client.error.code === 'NOT_FOUND') return ok({ port, stopped: false, managerStopped: true });
  return client.ok ? ok({ ...client.value, managerStopped: session !== undefined }) : client;
}

/**
 * Runs a plan against a TestClient through its running TestManager; the manager is started if there is none.
 * A client started here is stopped afterwards together with its manager, an attached one stays with its manager.
 */
export async function runTestPlan(
  options: BasePlatformOptions & {
    readonly plan: TestPlan;
    readonly port?: number;
    readonly startClient?: boolean;
    readonly stopClient?: boolean;
  },
): Promise<Result<TestRunOutcome>> {
  const { plan, port: requestedPort, startClient: startRequested, stopClient, timeoutMs = 600_000, ...base } = options;
  const startClient = !attaches({ port: requestedPort, startClient: startRequested });
  const stopAfter = stopClient ?? startClient;

  const client: Result<{ port: number; pid?: number }> = startClient
    ? await startTestClient({ ...base, port: requestedPort })
    : resolveExistingClient(requestedPort);
  if (!client.ok) return client;
  const { port, pid } = client.value;

  let stopped = false;
  let run: Result<TestRunReport>;
  try {
    const manager = await openManager(base, port);
    run = manager.ok ? await sendToManager(manager.value, plan.scenarios, timeoutMs) : manager;
  } finally {
    if (stopAfter) stopped = (await stopTestSession(port)).ok;
  }

  const clientInfo = { port, pid, startedHere: startClient, stopped };
  if (!run.ok) {
    const report = (run.error.details as { report?: TestRunReport } | undefined)?.report;
    return err(run.error.code, run.error.message, {
      details: { ...(run.error.details as object | undefined), summary: report && summarizeReport(report), client: clientInfo },
      remediation:
        run.error.remediation ??
        (report ? 'The report holds the steps finished before the interruption. Increase timeoutMs or fix the step that hangs.' : undefined),
    });
  }

  const report = run.value;
  const outcome: TestRunOutcome = { summary: summarizeReport(report), report, client: clientInfo };
  if (report.ok && report.completed) return ok(outcome);
  const message = !report.connected
    ? `TestManager could not connect to TestClient on port ${port}: ${report.error ?? 'unknown error'}`
    : report.error
      ? `TestManager failed: ${report.error}`
      : `${outcome.summary.scenariosFailed} of ${outcome.summary.scenarios} scenario(s) failed: ${outcome.summary.failures[0]?.error ?? ''}`;
  return err('EXECUTION_FAILED', message, { details: { ...outcome } });
}
