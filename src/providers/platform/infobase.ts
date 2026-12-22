import { resolve } from 'node:path';
import {
  type DatabaseConfig,
  type Result,
  buildConnectionString,
  err,
  ok,
} from '../../domain/index.js';
import { resolveSecretValue } from './config-loader.js';
import { discover1CBinary } from './discovery.js';
import { type RunCommandResult, makeTempLogFile, runProcess } from './runner.js';

export interface BasePlatformOptions {
  readonly db?: DatabaseConfig;
  readonly ibConnection?: string;
  readonly user?: string;
  readonly password?: string;
  readonly v8path?: string;
  readonly timeoutMs?: number;
  readonly disableStartupDialogs?: boolean;
  readonly disableStartupMessages?: boolean;
}

/**
 * The platform takes the rest of the argument after /F or /S as the value, so quotes inside it are not needed.
 * They are harmful on Windows: Node escapes them, and 1C then looks for the infobase in a wrong folder.
 */
export function connectionArg(connection: string): string {
  return connection.trim().replace(/^(\/[FS])\s*"([^"]*)"$/i, '$1$2');
}

function appendAuthAndConn(args: string[], options: BasePlatformOptions): Result<void> {
  if (options.ibConnection) {
    args.push(connectionArg(options.ibConnection));
  } else if (options.db) {
    try {
      args.push(connectionArg(buildConnectionString(options.db)));
    } catch (cause) {
      return err('CONFIG_ERROR', 'Invalid database configuration', { cause });
    }
  } else {
    return err('INVALID_INPUT', 'Either database id/config or ibConnection is required.', {
      remediation: 'Configure a database in .v8-project.json or pass ibConnection (e.g. /F"./build/ib").',
    });
  }

  const user = options.user ?? options.db?.user;
  const password = resolveSecretValue(options.password ?? options.db?.password);
  if (user) args.push(`/N${user}`);
  if (password) args.push(`/P${password}`);
  if (options.disableStartupDialogs !== false) args.push('/DisableStartupDialogs');
  if (options.disableStartupMessages !== false) args.push('/DisableStartupMessages');
  return ok(undefined);
}

function require1C(kind: 'designer' | 'thinClient', v8path?: string): Result<string> {
  const bin = discover1CBinary(kind, v8path);
  if (!bin) {
    return err('PLATFORM_MISSING', `1C:Enterprise binary (${kind === 'thinClient' ? '1cv8c' : '1cv8'}) not found.`, {
      remediation: 'Install 1C:Enterprise 8.3 or specify v8path in .v8-project.json / V8PATH env variable.',
    });
  }
  return ok(bin);
}

async function execDesigner(
  options: BasePlatformOptions,
  extraArgs: readonly string[],
  label: string,
): Promise<Result<RunCommandResult>> {
  const binRes = require1C('designer', options.v8path ?? options.db?.v8path);
  if (!binRes.ok) return binRes;

  const logFile = makeTempLogFile(`1ca-${label}`);
  const args: string[] = ['DESIGNER'];
  const authRes = appendAuthAndConn(args, options);
  if (!authRes.ok) return authRes;
  args.push(...extraArgs, '/Out', logFile, '-NoTruncate');

  return runProcess(binRes.value, args, { timeoutMs: options.timeoutMs, logFile });
}

export async function createInfobase(options: {
  readonly path: string;
  readonly v8path?: string;
  readonly useTemplate?: string;
  readonly timeoutMs?: number;
}): Promise<Result<RunCommandResult>> {
  const binRes = require1C('designer', options.v8path);
  if (!binRes.ok) return binRes;

  const logFile = makeTempLogFile('1ca-createib');
  const targetPath = resolve(options.path);
  // See connectionArg: Node escapes inner quotes on Windows.
  const args = ['CREATEINFOBASE', process.platform === 'win32' ? `File=${targetPath}` : `File="${targetPath}"`];
  if (options.useTemplate) {
    args.push('/UseTemplate', resolve(options.useTemplate));
  }
  args.push('/Out', logFile, '-NoTruncate');
  return runProcess(binRes.value, args, { timeoutMs: options.timeoutMs, logFile });
}

export async function dumpCf(
  options: BasePlatformOptions & { readonly outputPath: string; readonly extension?: string },
): Promise<Result<RunCommandResult>> {
  const args = ['/DumpCfg', resolve(options.outputPath)];
  if (options.extension) args.push('-Extension', options.extension);
  return execDesigner(options, args, 'dump-cf');
}

/** A designer run that must succeed: a non-zero exit code becomes an error with the 1C log. */
async function designerStep(
  options: BasePlatformOptions,
  args: readonly string[],
  label: string,
  what: string,
): Promise<Result<RunCommandResult>> {
  const res = await execDesigner(options, args, label);
  if (!res.ok) return res;
  if (res.value.exitCode !== 0) {
    return err('EXECUTION_FAILED', `${what} failed (exit code ${res.value.exitCode}): ${res.value.logOutput || res.value.stderr || 'no 1C log'}`, {
      details: { log: res.value.logOutput },
    });
  }
  return res;
}

function nonEmptyName(name: string | undefined): Result<string> {
  // 1C treats an empty extension name destructively (/DeleteCfg -Extension "" deletes the first one).
  if (!name?.trim()) return err('INVALID_INPUT', 'Extension name must not be empty.');
  return ok(name.trim());
}

/** Names of the extensions in the infobase (/DumpDBCfgList -AllExtensions). */
export async function listExtensions(options: BasePlatformOptions): Promise<Result<readonly string[]>> {
  const res = await designerStep(options, ['/DumpDBCfgList', '-AllExtensions'], 'list-ext', 'Listing extensions');
  if (!res.ok) return res;
  return ok((res.value.logOutput ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
}

export interface ExtensionCheck {
  readonly check: 'apply' | 'modules';
  readonly ok: boolean;
  readonly exitCode: number | null;
  readonly messages: readonly string[];
}

/**
 * Checks extensions: "apply" — can they be applied to the configuration
 * (/CheckCanApplyConfigurationExtensions, any log line is a refusal: the exit code is 0 for some of them);
 * "modules" — syntax check of their modules in the given contexts (/CheckConfig).
 */
export async function checkExtensions(
  options: BasePlatformOptions & {
    readonly extension?: string;
    readonly checks?: readonly ('apply' | 'modules')[];
    readonly contexts?: readonly string[];
  },
): Promise<Result<{ readonly ok: boolean; readonly checks: readonly ExtensionCheck[] }>> {
  if (options.extension !== undefined) {
    const name = nonEmptyName(options.extension);
    if (!name.ok) return name;
  }
  const target = options.extension ? ['-Extension', options.extension.trim()] : ['-AllExtensions'];
  const checks: ExtensionCheck[] = [];
  for (const check of options.checks?.length ? options.checks : (['apply', 'modules'] as const)) {
    const args =
      check === 'apply'
        ? ['/CheckCanApplyConfigurationExtensions', ...(options.extension ? target : [])]
        : ['/CheckConfig', ...(options.contexts?.length ? options.contexts : ['ThinClient', 'Server']).map((c) => `-${c.replace(/^-/, '')}`), ...target];
    const res = await execDesigner(options, args, `check-ext-${check}`);
    if (!res.ok) return res;
    const messages = (res.value.logOutput ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const passed = check === 'apply' ? res.value.exitCode === 0 && messages.length === 0 : res.value.exitCode === 0;
    checks.push({ check, ok: passed, exitCode: res.value.exitCode, messages: passed && check === 'modules' ? [] : messages });
  }
  return ok({ ok: checks.every((c) => c.ok), checks });
}

/** Deletes one extension (or all) and re-reads the list: the exit code alone proves nothing. */
export async function deleteExtensions(
  options: BasePlatformOptions & { readonly extension?: string; readonly all?: boolean },
): Promise<Result<{ readonly deleted: readonly string[]; readonly remaining: readonly string[] }>> {
  if (options.all && options.extension) return err('INVALID_INPUT', 'Pass either extension or all, not both.');
  if (!options.all) {
    const name = nonEmptyName(options.extension);
    if (!name.ok) return err('INVALID_INPUT', 'Name the extension to delete, or pass all: true.');
  }
  const before = await listExtensions(options);
  if (!before.ok) return before;
  const targets = options.all
    ? before.value
    : before.value.filter((n) => n.toLowerCase() === options.extension!.trim().toLowerCase());
  if (!options.all && targets.length === 0) {
    return err('NOT_FOUND', `Extension "${options.extension}" is not in the infobase.`, { details: { extensions: before.value } });
  }
  for (const name of targets) {
    const res = await designerStep(options, ['/DeleteCfg', '-Extension', name], 'delete-ext', `Deleting extension "${name}"`);
    if (!res.ok) return res;
  }
  const after = await listExtensions(options);
  if (!after.ok) return after;
  const left = targets.filter((t) => after.value.some((n) => n.toLowerCase() === t.toLowerCase()));
  if (left.length) return err('EXECUTION_FAILED', `1C reported success, but these extensions are still there: ${left.join(', ')}.`);
  return ok({ deleted: targets, remaining: after.value });
}

/**
 * Saves the current state before an overwriting load: a .dt for the whole infobase,
 * otherwise a .cf of the configuration or of the extension (skipped when the extension does not exist yet).
 */
export async function backupBeforeLoad(
  options: BasePlatformOptions & { readonly backupTo: string; readonly kind: 'dt' | 'cf'; readonly extension?: string },
): Promise<Result<{ readonly path?: string; readonly skipped?: string }>> {
  const path = resolve(options.backupTo);
  if (options.kind === 'dt') {
    const res = await designerStep(options, ['/DumpIB', path], 'backup-dt', 'Backup to .dt');
    return res.ok ? ok({ path }) : res;
  }
  if (options.extension) {
    const list = await listExtensions(options);
    if (!list.ok) return list;
    if (!list.value.some((n) => n.toLowerCase() === options.extension!.toLowerCase())) {
      return ok({ skipped: `extension "${options.extension}" is not in the infobase yet` });
    }
  }
  const args = ['/DumpCfg', path, ...(options.extension ? ['-Extension', options.extension] : [])];
  const res = await designerStep(options, args, 'backup-cf', 'Backup to .cf');
  return res.ok ? ok({ path }) : res;
}

export async function loadCf(
  options: BasePlatformOptions & { readonly inputPath: string; readonly updateDb?: boolean; readonly extension?: string },
): Promise<Result<RunCommandResult>> {
  const args = ['/LoadCfg', resolve(options.inputPath)];
  if (options.extension) args.push('-Extension', options.extension);
  if (options.updateDb) args.push('/UpdateDBCfg');
  return execDesigner(options, args, 'load-cf');
}

export async function dumpXml(
  options: BasePlatformOptions & {
    readonly outputDir: string;
    readonly extension?: string;
    readonly format?: 'Hierarchical' | 'Plain';
  },
): Promise<Result<RunCommandResult>> {
  const args = ['/DumpConfigToFiles', resolve(options.outputDir)];
  if (options.format) args.push('-Format', options.format);
  if (options.extension) args.push('-Extension', options.extension);
  return execDesigner(options, args, 'dump-xml');
}

export async function loadXml(
  options: BasePlatformOptions & {
    readonly inputDir: string;
    readonly extension?: string;
    readonly updateDb?: boolean;
    readonly partial?: boolean;
  },
): Promise<Result<RunCommandResult>> {
  const args = ['/LoadConfigFromFiles', resolve(options.inputDir)];
  if (options.extension) args.push('-Extension', options.extension);
  if (options.partial) args.push('-partial');
  if (options.updateDb) args.push('/UpdateDBCfg');
  return execDesigner(options, args, 'load-xml');
}

export async function dumpDt(options: BasePlatformOptions & { readonly outputPath: string }): Promise<Result<RunCommandResult>> {
  return execDesigner(options, ['/DumpIB', resolve(options.outputPath)], 'dump-dt');
}

export async function loadDt(
  options: BasePlatformOptions & { readonly inputPath: string; readonly jobsCount?: number; readonly unlockCode?: string },
): Promise<Result<RunCommandResult>> {
  const args = ['/RestoreIB', resolve(options.inputPath)];
  if (options.jobsCount !== undefined) args.push('-JobsCount', String(options.jobsCount));
  if (options.unlockCode) args.push(`/UC${options.unlockCode}`);
  return execDesigner(options, args, 'load-dt');
}

export async function updateDb(
  options: BasePlatformOptions & {
    readonly extension?: string;
    readonly dynamic?: boolean;
    readonly warningsAsErrors?: boolean;
  },
): Promise<Result<RunCommandResult>> {
  const args = ['/UpdateDBCfg'];
  if (options.dynamic) args.push('-Dynamic+');
  if (options.warningsAsErrors) args.push('-WarningsAsErrors');
  if (options.extension) args.push('-Extension', options.extension);
  return execDesigner(options, args, 'update-db');
}

export async function syntaxCheck(
  options: BasePlatformOptions & {
    readonly extension?: string;
    readonly mode?: readonly string[];
  },
): Promise<Result<RunCommandResult>> {
  const args = ['/CheckConfig'];
  const modes = options.mode?.length
    ? options.mode
    : ['-ThinClient', '-Server', '-ExternalConnection', '-ExtendedModulesCheck'];
  args.push(...modes);
  if (options.extension) args.push('-Extension', options.extension);
  return execDesigner(options, args, 'syntax-check');
}

export async function buildEpf(
  options: BasePlatformOptions & {
    readonly xmlPath: string;
    readonly outputPath: string;
  },
): Promise<Result<RunCommandResult>> {
  return execDesigner(
    options,
    ['/LoadExternalDataProcessorOrReportFromFiles', resolve(options.xmlPath), resolve(options.outputPath)],
    'build-epf',
  );
}

export async function dumpEpf(
  options: BasePlatformOptions & {
    readonly inputPath: string;
    readonly outputXmlPath: string;
    readonly format?: 'Hierarchical' | 'Plain';
  },
): Promise<Result<RunCommandResult>> {
  const args = ['/DumpExternalDataProcessorOrReportToFiles', resolve(options.outputXmlPath), resolve(options.inputPath)];
  if (options.format) args.push('-Format', options.format);
  return execDesigner(options, args, 'dump-epf');
}

export async function runEnterprise(
  options: BasePlatformOptions & {
    readonly execute?: string;
    readonly params?: string;
    readonly testManager?: boolean;
    readonly testClient?: boolean;
    readonly testClientPort?: number;
    readonly detach?: boolean;
    readonly thinClient?: boolean;
    readonly url?: string;
    readonly signal?: AbortSignal;
    /** 1C log of a detached process; a waited-for one gets a temporary log by itself. */
    readonly logFile?: string;
  },
): Promise<Result<RunCommandResult>> {
  const binKind = options.thinClient === false ? 'designer' : 'thinClient';
  let binRes = require1C(binKind, options.v8path ?? options.db?.v8path);
  if (!binRes.ok && binKind === 'thinClient') {
    binRes = require1C('designer', options.v8path ?? options.db?.v8path);
  }
  if (!binRes.ok) return binRes;

  const logFile = options.logFile ?? (options.detach ? undefined : makeTempLogFile('1ca-enterprise'));
  const args: string[] = ['ENTERPRISE'];
  const authRes = appendAuthAndConn(args, options);
  if (!authRes.ok) return authRes;

  if (options.execute) args.push('/Execute', resolve(options.execute));
  if (options.params) args.push('/C', options.params);
  if (options.url) args.push('/URL', options.url);
  if (options.testManager) args.push('/TESTMANAGER');
  if (options.testClient) {
    args.push('/TESTCLIENT');
    if (options.testClientPort) args.push('-TPort', String(options.testClientPort));
  }
  if (logFile) args.push('/Out', logFile, '-NoTruncate');

  return runProcess(binRes.value, args, {
    timeoutMs: options.timeoutMs,
    detach: options.detach,
    logFile,
    signal: options.signal,
  });
}

export async function runOscript(
  scriptPath: string,
  scriptArgs: readonly string[] = [],
  options: { readonly cwd?: string; readonly timeoutMs?: number } = {},
): Promise<Result<RunCommandResult>> {
  const env = await import('./discovery.js').then((m) => m.discoverEnvironment());
  if (!env.binaries.oscript) {
    return err('PLATFORM_MISSING', 'OneScript (oscript) binary not found.', {
      remediation: 'Install OneScript 2.x to run .os scripts.',
    });
  }
  return runProcess(env.binaries.oscript.path, [resolve(scriptPath), ...scriptArgs], {
    cwd: options.cwd,
    timeoutMs: options.timeoutMs,
  });
}
