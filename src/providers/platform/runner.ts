import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Result, err, ok, redactCommandArgs } from '../../domain/index.js';

export interface RunCommandOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly detach?: boolean;
  readonly logFile?: string;
  /** Aborting terminates the process; the promise resolves with TIMEOUT and the abort reason. */
  readonly signal?: AbortSignal;
}

export interface RunCommandResult {
  readonly command: string;
  readonly args: readonly string[];
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly logOutput?: string;
  readonly pid?: number;
  readonly detached?: boolean;
}

export function makeTempLogFile(prefix: string = '1ca'): string {
  return join(tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.log`);
}

function readLogSafely(logFile: string | undefined): string | undefined {
  if (!logFile || !existsSync(logFile)) return undefined;
  try {
    const raw = readFileSync(logFile, 'utf8').replace(/^\uFEFF/, '');
    return raw.trim();
  } catch {
    return undefined;
  }
}

export function runProcess(
  command: string,
  args: readonly string[],
  options: RunCommandOptions = {},
): Promise<Result<RunCommandResult>> {
  const safeArgs = redactCommandArgs(args);

  if (options.detach) {
    return new Promise((resolve) => {
      try {
        const child = spawn(command, [...args], {
          cwd: options.cwd,
          env: options.env ?? process.env,
          detached: true,
          stdio: 'ignore',
        });
        child.once('error', (cause) => {
          resolve(
            err('EXECUTION_FAILED', `Failed to start detached process: ${command}`, {
              details: { args: safeArgs },
              cause,
            }),
          );
        });
        child.once('spawn', () => {
          child.unref();
          resolve(
            ok({
              command,
              args: safeArgs,
              exitCode: null,
              signal: null,
              stdout: '',
              stderr: '',
              pid: child.pid,
              detached: true,
            }),
          );
        });
      } catch (cause) {
        resolve(
          err('EXECUTION_FAILED', `Failed to spawn detached process: ${command}`, {
            details: { args: safeArgs },
            cause,
          }),
        );
      }
    });
  }

  return new Promise((resolve) => {
    const timeoutMs = options.timeoutMs ?? 120_000;
    let settled = false;
    let stdout = '';
    let stderr = '';

    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const terminate = (message: string) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 2000).unref();
      } catch {
        // ignore cleanup errors
      }
      const logOutput = readLogSafely(options.logFile);
      resolve(
        err('TIMEOUT', message, {
          details: { args: safeArgs, stdout, stderr, logOutput },
          remediation: 'Increase timeoutMs or inspect the 1C log output.',
        }),
      );
    };
    const timer =
      timeoutMs > 0
        ? setTimeout(() => terminate(`Process timed out after ${timeoutMs}ms: ${command}`), timeoutMs)
        : undefined;
    options.signal?.addEventListener('abort', () => terminate(String(options.signal?.reason)), { once: true });

    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });

    child.once('error', (cause) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(
        err('EXECUTION_FAILED', `Failed to execute ${command}`, {
          details: { args: safeArgs },
          cause,
        }),
      );
    });

    child.once('close', (exitCode, signal) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      const logOutput = readLogSafely(options.logFile);
      if (options.logFile && existsSync(options.logFile)) {
        try {
          rmSync(options.logFile, { force: true });
        } catch {
          // ignore
        }
      }
      resolve(
        ok({
          command,
          args: safeArgs,
          exitCode,
          signal,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
          ...(logOutput !== undefined ? { logOutput } : {}),
        }),
      );
    });
  });
}
