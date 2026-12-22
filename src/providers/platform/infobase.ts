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

function appendAuthAndConn(args: string[], options: BasePlatformOptions): Result<void> {
  if (options.ibConnection) {
    args.push(options.ibConnection);
  } else if (options.db) {
    try {
      args.push(buildConnectionString(options.db));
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
  const args = ['CREATEINFOBASE', `File="${targetPath}"`];
  if (options.useTemplate) {
    args.push('/UseTemplate', resolve(options.useTemplate));
  }
  args.push('/Out', logFile, '-NoTruncate');
  return runProcess(binRes.value, args, { timeoutMs: options.timeoutMs, logFile });
}

export async function dumpCf(options: BasePlatformOptions & { readonly outputPath: string }): Promise<Result<RunCommandResult>> {
  return execDesigner(options, ['/DumpCfg', resolve(options.outputPath)], 'dump-cf');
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

export async function loadDt(options: BasePlatformOptions & { readonly inputPath: string }): Promise<Result<RunCommandResult>> {
  return execDesigner(options, ['/RestoreIB', resolve(options.inputPath)], 'load-dt');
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
  },
): Promise<Result<RunCommandResult>> {
  const binKind = options.thinClient === false ? 'designer' : 'thinClient';
  let binRes = require1C(binKind, options.v8path ?? options.db?.v8path);
  if (!binRes.ok && binKind === 'thinClient') {
    binRes = require1C('designer', options.v8path ?? options.db?.v8path);
  }
  if (!binRes.ok) return binRes;

  const logFile = options.detach ? undefined : makeTempLogFile('1ca-enterprise');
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
