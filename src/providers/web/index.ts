import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Result, err, ok } from '../../domain/index.js';
import { runProcess } from '../platform/runner.js';

export function resolveWebEngineRunScript(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '..', '..', '..', 'runtime', 'web-engine', 'run.mjs'),
    resolve(here, '..', '..', 'runtime', 'web-engine', 'run.mjs'),
    resolve(process.cwd(), 'runtime', 'web-engine', 'run.mjs'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function parseJsonOrText(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return {};
  try {
    return JSON.parse(trimmed);
  } catch {
    return { output: trimmed };
  }
}

async function execWebRunner(
  args: readonly string[],
  options: { readonly env?: NodeJS.ProcessEnv; readonly timeoutMs?: number; readonly detach?: boolean } = {},
): Promise<Result<unknown>> {
  const runScript = resolveWebEngineRunScript();
  if (!existsSync(runScript)) {
    return err('NOT_FOUND', `Web automation engine not found at ${runScript}`);
  }
  const res = await runProcess(process.execPath, [runScript, ...args], {
    env: options.env,
    timeoutMs: options.timeoutMs ?? 120_000,
    detach: options.detach,
  });
  if (!res.ok) return res;
  if (options.detach) {
    return ok({ started: true, pid: res.value.pid });
  }
  if (res.value.exitCode !== 0) {
    return err('WEB_ERROR', `Web engine exited with code ${res.value.exitCode}`, {
      details: { stdout: res.value.stdout, stderr: res.value.stderr },
    });
  }
  return ok(parseJsonOrText(res.value.stdout));
}

function withCredsEnv(user?: string, password?: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...(user ? { WEB_TEST_USER: user } : {}),
    ...(password !== undefined ? { WEB_TEST_PASSWORD: password } : {}),
  };
}

export async function webStartSession(options: {
  readonly url: string;
  readonly session?: string;
  readonly user?: string;
  readonly password?: string;
  readonly headless?: boolean;
}): Promise<Result<unknown>> {
  const args = ['start', options.url];
  if (options.session) args.push(`--session=${options.session}`);
  if (options.headless) args.push('--headless');
  return execWebRunner(args, {
    env: withCredsEnv(options.user, options.password),
    detach: true,
  });
}

export async function webSessionStatus(session?: string): Promise<Result<unknown>> {
  const args = ['status'];
  if (session) args.push(`--session=${session}`);
  return execWebRunner(args, { timeoutMs: 15_000 });
}

export async function webListSessions(): Promise<Result<unknown>> {
  return execWebRunner(['sessions'], { timeoutMs: 15_000 });
}

export async function webStopSession(session?: string): Promise<Result<unknown>> {
  const args = ['stop'];
  if (session) args.push(`--session=${session}`);
  return execWebRunner(args, { timeoutMs: 30_000 });
}

export async function webScreenshot(outputPath: string, session?: string): Promise<Result<unknown>> {
  const args = ['shot', resolve(outputPath)];
  if (session) args.push(`--session=${session}`);
  return execWebRunner(args, { timeoutMs: 30_000 });
}

export async function webRunScript(options: {
  readonly url: string;
  readonly scriptPath: string;
  readonly user?: string;
  readonly password?: string;
  readonly timeoutMin?: number;
}): Promise<Result<unknown>> {
  const args = ['run', options.url, resolve(options.scriptPath)];
  if (options.timeoutMin) args.push(`--timeout-min=${options.timeoutMin}`);
  return execWebRunner(args, {
    env: withCredsEnv(options.user, options.password),
    timeoutMs: (options.timeoutMin ?? 10) * 60_000 + 30_000,
  });
}

export async function webExecScript(options: {
  readonly scriptPath: string;
  readonly session?: string;
  readonly timeoutMs?: number;
  readonly noRecord?: boolean;
}): Promise<Result<unknown>> {
  const args = ['exec', resolve(options.scriptPath)];
  if (options.session) args.push(`--session=${options.session}`);
  if (options.noRecord) args.push('--no-record');
  return execWebRunner(args, { timeoutMs: options.timeoutMs ?? 120_000 });
}

export async function webExecInline(options: {
  readonly code: string;
  readonly session?: string;
  readonly timeoutMs?: number;
}): Promise<Result<unknown>> {
  const { writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const tmpFile = join(tmpdir(), `1ca-web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.js`);
  try {
    writeFileSync(tmpFile, options.code, 'utf8');
    return await webExecScript({
      scriptPath: tmpFile,
      session: options.session,
      timeoutMs: options.timeoutMs,
      noRecord: true,
    });
  } finally {
    try {
      rmSync(tmpFile, { force: true });
    } catch {
      // ignore
    }
  }
}

export async function webOpenAndFill(options: {
  readonly session?: string;
  readonly navigate?: { readonly section?: string; readonly command?: string; readonly link?: string };
  readonly fields?: Record<string, unknown>;
  readonly click?: string;
  readonly readState?: boolean;
}): Promise<Result<unknown>> {
  const lines: string[] = [];
  if (options.navigate?.link) {
    lines.push(`await navigateLink(${JSON.stringify(options.navigate.link)});`);
  } else {
    if (options.navigate?.section) {
      lines.push(`await navigateSection(${JSON.stringify(options.navigate.section)});`);
    }
    if (options.navigate?.command) {
      lines.push(`await openCommand(${JSON.stringify(options.navigate.command)});`);
    }
  }
  if (options.fields && Object.keys(options.fields).length > 0) {
    lines.push(`await fillFields(${JSON.stringify(options.fields)});`);
  }
  if (options.click) {
    lines.push(`await clickElement(${JSON.stringify(options.click)});`);
  }
  if (options.readState !== false) {
    lines.push(`const __state = await getFormState();`);
    lines.push(`console.log(JSON.stringify(__state));`);
  }
  return webExecInline({ code: lines.join('\n'), session: options.session });
}
