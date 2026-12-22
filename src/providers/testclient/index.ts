import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Result, err, ok } from '../../domain/index.js';
import { type BasePlatformOptions, buildEpf, runEnterprise } from '../platform/infobase.js';
import { type TestClientInfo, cacheDir, listTestClients, startTestClient, stopTestClient } from './clients.js';
import { type TestPlan } from './feature.js';

export * from './clients.js';
export * from './feature.js';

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

/** Builds TestManager.epf once per source revision; later runs reuse the cached file. */
export async function ensureTestManagerEpf(
  options: BasePlatformOptions,
): Promise<Result<{ readonly epfPath: string; readonly built: boolean }>> {
  const sourceDir = resolveTestManagerSourceDir();
  const rootXml = join(sourceDir, 'TestManager.xml');
  if (!existsSync(rootXml)) {
    return err('NOT_FOUND', `TestManager sources not found: ${rootXml}`);
  }
  const hash = createHash('sha256');
  for (const file of listFiles(sourceDir).sort()) {
    hash.update(relative(sourceDir, file));
    hash.update(readFileSync(file));
  }
  const epfPath = join(cacheDir('epf'), `TestManager-${hash.digest('hex').slice(0, 16)}.epf`);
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
        rmSync(join(dirname(epfPath), old), { force: true });
      }
    }
    return ok({ epfPath, built: true });
  } finally {
    rmSync(buildDir, { recursive: true, force: true });
  }
}

export interface StepReport {
  readonly index: number;
  readonly action: string;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly text?: string;
  readonly line?: number;
  readonly error?: string;
  readonly data?: unknown;
  readonly openForms?: readonly string[];
  readonly messages?: readonly string[];
  /** Text of the modal question/error window that covered the form when the step failed. */
  readonly dialog?: string;
  readonly durationMs?: number;
}

export interface ScenarioReport {
  readonly name: string;
  /** Absent when the manager was interrupted in the middle of the scenario. */
  readonly status?: 'passed' | 'failed';
  readonly durationMs?: number;
  readonly steps: readonly StepReport[];
}

export interface TestRunReport {
  readonly ok: boolean;
  readonly connected: boolean;
  readonly completed: boolean;
  readonly error?: string;
  readonly durationMs?: number;
  readonly scenarios: readonly ScenarioReport[];
}

export function summarizeReport(report: TestRunReport) {
  const steps = report.scenarios.flatMap((s) => s.steps);
  const count = (status: StepReport['status']) => steps.filter((s) => s.status === status).length;
  const passed = report.scenarios.filter((s) => s.status === 'passed').length;
  return {
    scenarios: report.scenarios.length,
    scenariosPassed: passed,
    scenariosFailed: report.scenarios.length - passed,
    steps: steps.length,
    stepsPassed: count('passed'),
    stepsFailed: count('failed'),
    stepsSkipped: count('skipped'),
    failures: report.scenarios.flatMap((scenario) =>
      scenario.steps
        .filter((s) => s.status === 'failed')
        .map((s) => ({
          scenario: scenario.name,
          action: s.action,
          text: s.text,
          line: s.line,
          error: s.error,
          openForms: s.openForms,
          messages: s.messages,
          dialog: s.dialog,
        })),
    ),
  };
}

function readReport(path: string): TestRunReport | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as TestRunReport;
  } catch {
    // The manager was killed while writing.
    return undefined;
  }
}

export interface TestRunOutcome {
  readonly summary: ReturnType<typeof summarizeReport>;
  readonly report: TestRunReport;
  readonly client: { readonly port: number; readonly pid?: number; readonly startedHere: boolean; readonly stopped: boolean };
}

const MANAGER_STARTUP_TIMEOUT_MS = 60_000;

const SECURITY_WARNING_HINT =
  'A window blocks the start: usually the 1C security warning about external data processors. ' +
  'Ask the infobase owner to clear "Защита от опасных действий" for the test user (Конфигуратор → Администрирование → Пользователи), ' +
  'or to allow this infobase in conf.cfg via DisableUnsafeActionProtection. A login window means wrong or missing credentials; ' +
  '"непредвиденная ошибка" means the TestManager module does not compile.';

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

/**
 * Runs a plan in a fresh /TESTMANAGER session against a TestClient.
 * By default a dedicated client is started and stopped; startClient=false attaches to a running one.
 */
export async function runTestPlan(
  options: BasePlatformOptions & {
    readonly plan: TestPlan;
    readonly port?: number;
    readonly startClient?: boolean;
    readonly stopClient?: boolean;
  },
): Promise<Result<TestRunOutcome>> {
  const { plan, port: requestedPort, startClient = true, stopClient = startClient, timeoutMs, ...base } = options;

  const existing = startClient ? undefined : resolveExistingClient(requestedPort);
  if (existing && !existing.ok) return existing;

  const epfRes = await ensureTestManagerEpf(base);
  if (!epfRes.ok) return epfRes;

  let client: { port: number; pid?: number };
  if (existing) {
    client = existing.value;
  } else {
    const started: Result<TestClientInfo> = await startTestClient({ ...base, port: requestedPort });
    if (!started.ok) return started;
    client = started.value;
  }

  const runDir = mkdtempSync(join(cacheDir('runs'), 'run-'));
  let stopped = false;
  try {
    const planPath = join(runDir, 'plan.json');
    const resultPath = join(runDir, 'result.json');
    writeFileSync(planPath, JSON.stringify({ ...plan, port: client.port }), { encoding: 'utf8', mode: 0o600 });

    // The manager writes the report as soon as its form opens. No file means a modal window blocks the start.
    const startup = new AbortController();
    const startupTimer = setTimeout(() => {
      if (!existsSync(resultPath)) startup.abort(`TestManager did not start in ${MANAGER_STARTUP_TIMEOUT_MS / 1000}s`);
    }, MANAGER_STARTUP_TIMEOUT_MS);

    const managerRes = await runEnterprise({
      signal: startup.signal,
      ...base,
      testManager: true,
      execute: epfRes.value.epfPath,
      params: `${planPath}|${resultPath}`,
      detach: false,
      timeoutMs: timeoutMs ?? 600_000,
    });
    clearTimeout(startupTimer);

    if (stopClient) stopped = (await stopTestClient(client.port)).ok;
    const clientInfo = { port: client.port, pid: client.pid, startedHere: startClient, stopped };
    const report = readReport(resultPath);
    const summary = report ? summarizeReport(report) : undefined;

    if (!managerRes.ok) {
      return err(managerRes.error.code, `TestManager was interrupted: ${managerRes.error.message}`, {
        details: { ...managerRes.error.details, summary, report, client: clientInfo },
        remediation: report
          ? 'The report holds the steps finished before the interruption. Increase timeoutMs or fix the step that hangs.'
          : SECURITY_WARNING_HINT,
      });
    }
    if (!report || !summary) {
      return err('EXECUTION_FAILED', `TestManager exited before running the plan: ${managerRes.value.logOutput || 'no 1C log output'}`, {
        details: {
          exitCode: managerRes.value.exitCode,
          stderr: managerRes.value.stderr,
          client: clientInfo,
        },
        remediation: 'Check credentials, 1C license, and that the user may open external data processors.',
      });
    }

    const outcome: TestRunOutcome = { summary, report, client: clientInfo };
    if (report.ok && report.completed) return ok(outcome);

    const message = !report.connected
      ? `TestManager could not connect to TestClient on port ${client.port}: ${report.error ?? 'unknown error'}`
      : report.error
        ? `TestManager failed: ${report.error}`
        : !report.completed
          ? 'TestManager was closed before the plan finished.'
          : `${summary.scenariosFailed} of ${summary.scenarios} scenario(s) failed: ${summary.failures[0]?.error ?? ''}`;
    return err('EXECUTION_FAILED', message, { details: { ...outcome } });
  } finally {
    if (stopClient && !stopped) await stopTestClient(client.port);
    rmSync(runDir, { recursive: true, force: true });
  }
}
