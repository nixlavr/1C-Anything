import { resolve } from 'node:path';
import { z } from 'zod';
import {
  type DatabaseConfig,
  type ObservationSource,
  type Result,
  type ToolEnvelope,
  err,
  makeEnvelope,
  ok,
} from '../domain/index.js';
import {
  type BasePlatformOptions,
  backupBeforeLoad,
  buildEpf,
  checkExtensions,
  createInfobase,
  deleteExtensions,
  listExtensions,
  discoverEnvironment,
  dumpCf,
  dumpDt,
  dumpEpf,
  dumpXml,
  loadCf,
  loadDt,
  loadProjectConfig,
  loadXml,
  resolveDatabase,
  runEnterprise,
  syntaxCheck,
  updateDb,
} from '../providers/platform/index.js';
import { bslLsStatus, formatBsl, installBslLs, lintBsl } from '../providers/bslls/index.js';
import {
  getDiagnosticByCode,
  getStandard,
  listStandards,
  listStandardsSources,
  searchStandards,
} from '../providers/standards/index.js';
import {
  SUPPORTED_STEP_PHRASES,
  TEST_ACTIONS,
  featureToPlan,
  hasManagerFor,
  listManagerSessions,
  listTestClients,
  normalizePlan,
  runTestPlan,
  startTestSession,
  stopTestSession,
} from '../providers/testclient/index.js';
import {
  VANESSA_KNOWN_MCP_TOOLS,
  callVanessaMcpTool,
  generateFeature,
  getVanessaStatus,
  parseFeatureFile,
  runVanessaFeature,
  startVanessaSession,
  stopVanessaScenario,
} from '../providers/vanessa/index.js';
import {
  webExecInline,
  webListSessions,
  webOpenAndFill,
  webRunScript,
  webScreenshot,
  webSessionStatus,
  webStartSession,
  webStopSession,
} from '../providers/web/index.js';
import {
  METADATA_OBJECT_TYPES,
  cfInfo,
  cfInit,
  cfValidate,
  cfeInit,
  cfeScanInterceptors,
  formInfo,
  formValidate,
  initExternalObject,
  metaInfo,
  metaValidate,
  roleInfo,
  skdInfo,
  subsystemInfo,
  validateExternalObject,
  validateXmlWellFormed,
} from '../providers/xml/index.js';

export type ToolFamily = 'platform' | 'xml' | 'web' | 'vanessa' | 'testclient' | 'standards' | 'bsl';

export interface ToolDefinition<TShape extends z.ZodRawShape = z.ZodRawShape> {
  readonly name: string;
  readonly family: ToolFamily;
  readonly description: string;
  readonly source: ObservationSource;
  readonly readOnly: boolean;
  readonly destructive?: boolean;
  readonly inputShape: TShape;
  readonly run: (input: z.infer<z.ZodObject<TShape>>) => Promise<Result<unknown>>;
}

function defineTool<TShape extends z.ZodRawShape>(def: ToolDefinition<TShape>): ToolDefinition<any> {
  return def;
}

const dbTargetFields = {
  dbId: z.string().optional().describe('Database id or alias from .v8-project.json / autumn-properties.json'),
  ibConnection: z.string().optional().describe('Explicit 1C connection string (/F"..." or /S"server\\ref")'),
  user: z.string().optional().describe('1C infobase user name'),
  password: z.string().optional().describe('1C infobase password or secret://env/VAR'),
  projectDir: z.string().optional().describe('Project root directory for config lookup'),
  timeoutMs: z.number().int().positive().optional().describe('Operation timeout in milliseconds'),
};

const backupField = z
  .string()
  .optional()
  .describe('Save the current configuration (or the extension) to this .cf / .cfe file before loading');

/** Runs an overwriting load after an optional backup; the backup result is reported with it. */
async function withBackup<T>(
  opts: BasePlatformOptions,
  backupTo: string | undefined,
  kind: 'cf' | 'dt',
  extension: string | undefined,
  load: () => Promise<Result<T>>,
): Promise<Result<T | (T & { readonly backup: { readonly path?: string; readonly skipped?: string } })>> {
  if (!backupTo) return load();
  const backup = await backupBeforeLoad({ ...opts, backupTo, kind, extension });
  if (!backup.ok) {
    return err('EXECUTION_FAILED', `Backup failed, nothing was loaded: ${backup.error.message}`, { details: backup.error.details });
  }
  const res = await load();
  if (!res.ok) return err(res.error.code, res.error.message, { ...res.error, details: { ...(res.error.details as object), backup: backup.value } });
  return ok({ ...(res.value as object), backup: backup.value } as T & { readonly backup: { readonly path?: string; readonly skipped?: string } });
}

/** 1C resolves a relative path from its own working folder, the config means its own one. */
function absoluteDbPath(db: DatabaseConfig, projectDir: string): DatabaseConfig {
  return db.type === 'file' && db.path ? { ...db, path: resolve(projectDir, db.path) } : db;
}

function resolveDbOptions(input: {
  dbId?: string;
  ibConnection?: string;
  user?: string;
  password?: string;
  projectDir?: string;
  timeoutMs?: number;
}) {
  const cfgRes = loadProjectConfig(input.projectDir ?? process.cwd());
  if (!cfgRes.ok) return cfgRes;
  const cfg = cfgRes.value;
  if (input.ibConnection) {
    return ok({
      cfg,
      opts: {
        db: undefined,
        ibConnection: input.ibConnection,
        user: input.user,
        password: input.password,
        v8path: cfg.v8path,
        timeoutMs: input.timeoutMs,
      },
    });
  }
  const dbRes = resolveDatabase(cfg, input.dbId);
  if (!dbRes.ok) return dbRes;
  return ok({
    cfg,
    opts: {
      db: absoluteDbPath(dbRes.value, cfg.projectDir),
      ibConnection: undefined,
      user: input.user,
      password: input.password,
      v8path: dbRes.value.v8path ?? cfg.v8path,
      timeoutMs: input.timeoutMs,
    },
  });
}

const testRunFields = {
  ...dbTargetFields,
  port: z.number().int().min(1024).max(65535).optional().describe('TestClient port (default: first free port, or the only running client)'),
  startClient: z
    .boolean()
    .optional()
    .describe('Start a dedicated TestClient. false attaches to a running one. Default: attach if "port" names a client started by tc_start, else start'),
  stopClient: z.boolean().optional().describe('Stop the TestClient afterwards (default: only if it was started by this call)'),
};

/** A running client already has a manager logged in to its infobase, so the infobase may be omitted. */
function resolveTestTarget(input: Parameters<typeof resolveDbOptions>[0] & { port?: number; startClient?: boolean }) {
  if (!input.dbId && !input.ibConnection && hasManagerFor(input)) return ok({ timeoutMs: input.timeoutMs } as BasePlatformOptions);
  const r = resolveDbOptions(input);
  return r.ok ? ok(r.value.opts as BasePlatformOptions) : r;
}

const testStepSchema = z.looseObject({ action: z.string().describe('Action name, see tc_steps') });

function resolveVanessaEndpoint(input: { host?: string; port?: number; timeoutMs?: number; projectDir?: string }) {
  const cfgRes = loadProjectConfig(input.projectDir ?? process.cwd());
  const cfgVanessa = cfgRes.ok ? cfgRes.value.vanessa : undefined;
  return {
    host: input.host ?? cfgVanessa?.host ?? '127.0.0.1',
    port: input.port ?? cfgVanessa?.port ?? 9874,
    timeoutMs: input.timeoutMs,
  };
}

export const TOOL_REGISTRY: readonly ToolDefinition[] = [
  defineTool({
    name: 'env_doctor',
    family: 'platform',
    description: 'Inspect local 1C environment: 1cv8, 1cv8c, ibcmd, oscript, chromium, firefox, ffmpeg, Node.js, and project config.',
    source: 'platform-cli',
    readOnly: true,
    inputShape: {
      projectDir: z.string().optional().describe('Project directory to inspect for config'),
    },
    async run(input) {
      const cfgRes = loadProjectConfig(input.projectDir ?? process.cwd());
      const v8path = cfgRes.ok ? cfgRes.value.v8path : undefined;
      const env = discoverEnvironment(v8path);
      const standards = listStandardsSources();
      return ok({
        environment: env,
        projectConfig: cfgRes.ok
          ? {
              format: cfgRes.value.format,
              sourceFile: cfgRes.value.sourceFile,
              databaseCount: cfgRes.value.databases.length,
              defaultDatabase: cfgRes.value.defaultDatabase,
            }
          : { error: cfgRes.error.message },
        standards: standards.ok ? standards.value : { error: standards.error.message },
      });
    },
  }),
  defineTool({
    name: 'config_info',
    family: 'platform',
    description: 'Load and inspect unified project configuration (.v8-project.json or autumn-properties.json).',
    source: 'config-loader',
    readOnly: true,
    inputShape: {
      projectDir: z.string().optional().describe('Directory to search upwards from'),
    },
    async run(input) {
      const res = loadProjectConfig(input.projectDir ?? process.cwd());
      if (!res.ok) return res;
      return ok({
        ...res.value,
        databases: res.value.databases.map((d) => ({ ...d, password: d.password ? '***' : undefined })),
      });
    },
  }),
  defineTool({
    name: 'db_list',
    family: 'platform',
    description: 'List configured 1C infobases from project configuration.',
    source: 'config-loader',
    readOnly: true,
    inputShape: {
      projectDir: z.string().optional(),
    },
    async run(input) {
      const res = loadProjectConfig(input.projectDir ?? process.cwd());
      if (!res.ok) return res;
      return ok({
        sourceFile: res.value.sourceFile,
        defaultDatabase: res.value.defaultDatabase,
        databases: res.value.databases.map((d) => ({
          id: d.id,
          name: d.name,
          type: d.type,
          path: d.path,
          server: d.server,
          ref: d.ref,
          aliases: d.aliases,
          configSrc: d.configSrc,
          webUrl: d.webUrl,
          user: d.user,
        })),
      });
    },
  }),
  defineTool({
    name: 'db_create',
    family: 'platform',
    description: 'Create a new file-based 1C infobase (CREATEINFOBASE), optionally from a .cf/.dt template.',
    source: 'platform-cli',
    readOnly: false,
    inputShape: {
      path: z.string().describe('Target directory for the new file infobase'),
      useTemplate: z.string().optional().describe('Optional path to .cf or .dt template'),
      v8path: z.string().optional(),
      timeoutMs: z.number().int().positive().optional(),
    },
    async run(input) {
      return createInfobase(input);
    },
  }),
  defineTool({
    name: 'db_dump_cf',
    family: 'platform',
    description: 'Dump the infobase configuration to a .cf file, or an extension to a .cfe file (with "extension").',
    source: 'platform-cli',
    readOnly: true,
    inputShape: {
      ...dbTargetFields,
      outputPath: z.string(),
      extension: z.string().optional().describe('Extension name: dump it to .cfe instead of the configuration'),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return dumpCf({ ...r.value.opts, outputPath: input.outputPath, extension: input.extension });
    },
  }),
  defineTool({
    name: 'db_load_cf',
    family: 'platform',
    description: 'Load a .cf configuration file, or a .cfe extension (with "extension"), into a 1C infobase.',
    source: 'platform-cli',
    readOnly: false,
    destructive: true,
    inputShape: {
      ...dbTargetFields,
      inputPath: z.string(),
      updateDb: z.boolean().optional(),
      extension: z.string().optional().describe('Extension name when loading a .cfe file'),
      backupTo: backupField,
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return withBackup(r.value.opts, input.backupTo, 'cf', input.extension, () =>
        loadCf({ ...r.value.opts, inputPath: input.inputPath, updateDb: input.updateDb, extension: input.extension }),
      );
    },
  }),
  defineTool({
    name: 'db_dump_xml',
    family: 'platform',
    description: 'Dump 1C configuration or extension to XML source files (/DumpConfigToFiles).',
    source: 'platform-cli',
    readOnly: true,
    inputShape: {
      ...dbTargetFields,
      outputDir: z.string(),
      extension: z.string().optional(),
      format: z.enum(['Hierarchical', 'Plain']).optional(),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return dumpXml({ ...r.value.opts, outputDir: input.outputDir, extension: input.extension, format: input.format });
    },
  }),
  defineTool({
    name: 'db_load_xml',
    family: 'platform',
    description: 'Load 1C configuration or extension from XML source files (/LoadConfigFromFiles).',
    source: 'platform-cli',
    readOnly: false,
    destructive: true,
    inputShape: {
      ...dbTargetFields,
      inputDir: z.string(),
      extension: z.string().optional(),
      updateDb: z.boolean().optional(),
      partial: z.boolean().optional(),
      backupTo: backupField,
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return withBackup(r.value.opts, input.backupTo, 'cf', input.extension, () =>
        loadXml({
          ...r.value.opts,
          inputDir: input.inputDir,
          extension: input.extension,
          updateDb: input.updateDb,
          partial: input.partial,
        }),
      );
    },
  }),
  defineTool({
    name: 'db_dump_dt',
    family: 'platform',
    description: 'Export a 1C infobase backup to a .dt file (/DumpIB).',
    source: 'platform-cli',
    readOnly: true,
    inputShape: { ...dbTargetFields, outputPath: z.string() },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return dumpDt({ ...r.value.opts, outputPath: input.outputPath });
    },
  }),
  defineTool({
    name: 'db_load_dt',
    family: 'platform',
    description:
      'Restore a 1C infobase from a .dt file (/RestoreIB): REPLACES the whole infobase, configuration and data. Ask the user first; pass backupTo to save the current state as .dt. No db_update is needed afterwards.',
    source: 'platform-cli',
    readOnly: false,
    destructive: true,
    inputShape: {
      ...dbTargetFields,
      inputPath: z.string(),
      backupTo: z.string().optional().describe('Dump the current infobase to this .dt file first'),
      jobsCount: z.number().int().min(0).optional().describe('Parallel load jobs (0 = number of CPUs)'),
      unlockCode: z.string().optional().describe('Unlock code (/UC) when session start is blocked'),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return withBackup(r.value.opts, input.backupTo, 'dt', undefined, () =>
        loadDt({ ...r.value.opts, inputPath: input.inputPath, jobsCount: input.jobsCount, unlockCode: input.unlockCode }),
      );
    },
  }),
  defineTool({
    name: 'db_ext_list',
    family: 'platform',
    description: 'List the configuration extensions in the infobase (/DumpDBCfgList -AllExtensions).',
    source: 'platform-cli',
    readOnly: true,
    inputShape: { ...dbTargetFields },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return listExtensions(r.value.opts);
    },
  }),
  defineTool({
    name: 'db_ext_check',
    family: 'platform',
    description:
      'Check extensions in the infobase: "apply" — can they be applied to the current configuration; "modules" — syntax check of their modules (contexts, default ThinClient + Server). One extension or all.',
    source: 'platform-cli',
    readOnly: true,
    inputShape: {
      ...dbTargetFields,
      extension: z.string().optional().describe('Extension name; all extensions when omitted'),
      checks: z.array(z.enum(['apply', 'modules'])).optional(),
      contexts: z.array(z.string()).optional().describe('e.g. ThinClient, WebClient, Server, ExternalConnection'),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return checkExtensions({ ...r.value.opts, extension: input.extension, checks: input.checks, contexts: input.contexts });
    },
  }),
  defineTool({
    name: 'db_ext_delete',
    family: 'platform',
    description:
      'Delete an extension (or all with all: true) from the infobase; the list is re-read afterwards. Dump it first with db_dump_cf (extension) if it may be needed again.',
    source: 'platform-cli',
    readOnly: false,
    destructive: true,
    inputShape: { ...dbTargetFields, extension: z.string().optional(), all: z.boolean().optional() },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return deleteExtensions({ ...r.value.opts, extension: input.extension, all: input.all });
    },
  }),
  defineTool({
    name: 'db_update',
    family: 'platform',
    description: 'Update the 1C database configuration (/UpdateDBCfg).',
    source: 'platform-cli',
    readOnly: false,
    inputShape: {
      ...dbTargetFields,
      extension: z.string().optional(),
      dynamic: z.boolean().optional(),
      warningsAsErrors: z.boolean().optional(),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return updateDb({
        ...r.value.opts,
        extension: input.extension,
        dynamic: input.dynamic,
        warningsAsErrors: input.warningsAsErrors,
      });
    },
  }),
  defineTool({
    name: 'db_syntax_check',
    family: 'platform',
    description: 'Run 1C Designer configuration/module syntax check (/CheckConfig).',
    source: 'platform-cli',
    readOnly: true,
    inputShape: {
      ...dbTargetFields,
      extension: z.string().optional(),
      mode: z.array(z.string()).optional(),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return syntaxCheck({ ...r.value.opts, extension: input.extension, mode: input.mode });
    },
  }),
  defineTool({
    name: 'db_run',
    family: 'platform',
    description: 'Launch 1C:Enterprise client against an infobase (optionally with /Execute, /C, /URL, /TESTMANAGER, /TESTCLIENT).',
    source: 'platform-cli',
    readOnly: false,
    inputShape: {
      ...dbTargetFields,
      execute: z.string().optional(),
      params: z.string().optional(),
      url: z.string().optional(),
      testManager: z.boolean().optional(),
      testClient: z.boolean().optional(),
      testClientPort: z.number().int().positive().optional(),
      detach: z.boolean().optional(),
      thinClient: z.boolean().optional(),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return runEnterprise({
        ...r.value.opts,
        execute: input.execute,
        params: input.params,
        url: input.url,
        testManager: input.testManager,
        testClient: input.testClient,
        testClientPort: input.testClientPort,
        detach: input.detach ?? true,
        thinClient: input.thinClient,
      });
    },
  }),
  defineTool({
    name: 'epf_build',
    family: 'platform',
    description: 'Build an external data processor (.epf) or report (.erf) from XML sources using 1C Designer.',
    source: 'platform-cli',
    readOnly: false,
    inputShape: { ...dbTargetFields, xmlPath: z.string(), outputPath: z.string() },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return buildEpf({ ...r.value.opts, xmlPath: input.xmlPath, outputPath: input.outputPath });
    },
  }),
  defineTool({
    name: 'epf_dump',
    family: 'platform',
    description: 'Decompile an external data processor (.epf) or report (.erf) into XML sources using 1C Designer.',
    source: 'platform-cli',
    readOnly: true,
    inputShape: {
      ...dbTargetFields,
      inputPath: z.string(),
      outputXmlPath: z.string(),
      format: z.enum(['Hierarchical', 'Plain']).optional(),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return dumpEpf({
        ...r.value.opts,
        inputPath: input.inputPath,
        outputXmlPath: input.outputXmlPath,
        format: input.format,
      });
    },
  }),

  defineTool({
    name: 'xml_validate',
    family: 'xml',
    description: 'Validate that a 1C XML file is well-formed UTF-8 XML.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { filePath: z.string() },
    async run(input) {
      return validateXmlWellFormed(input.filePath);
    },
  }),
  defineTool({
    name: 'cf_info',
    family: 'xml',
    description: 'Parse Configuration.xml and summarize properties, compatibility mode, extension flags, and child objects.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { path: z.string().describe('Path to configuration directory or Configuration.xml') },
    async run(input) {
      return cfInfo(input.path);
    },
  }),
  defineTool({
    name: 'cf_init',
    family: 'xml',
    description: 'Generate an empty 1C configuration XML scaffold (Configuration.xml, Languages, ManagedApplicationModule.bsl).',
    source: 'xml-builder',
    readOnly: false,
    inputShape: {
      outputDir: z.string(),
      name: z.string(),
      synonym: z.string().optional(),
      version: z.string().optional(),
      vendor: z.string().optional(),
      compatibilityMode: z.string().optional(),
      formatVersion: z.string().optional(),
    },
    async run(input) {
      return cfInit(input);
    },
  }),
  defineTool({
    name: 'cf_validate',
    family: 'xml',
    description: 'Validate Configuration.xml structure and default language file presence.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { path: z.string() },
    async run(input) {
      return cfValidate(input.path);
    },
  }),
  defineTool({
    name: 'cfe_init',
    family: 'xml',
    description: 'Generate a 1C configuration extension (CFE) XML scaffold.',
    source: 'xml-builder',
    readOnly: false,
    inputShape: {
      outputDir: z.string(),
      name: z.string(),
      synonym: z.string().optional(),
      namePrefix: z.string().optional(),
      purpose: z.enum(['Customization', 'AddOn', 'Patch']).optional(),
      compatibilityMode: z.string().optional(),
      formatVersion: z.string().optional(),
    },
    async run(input) {
      return cfeInit(input);
    },
  }),
  defineTool({
    name: 'cfe_scan',
    family: 'xml',
    description: 'Inspect a 1C configuration extension (CFE) and list all method interceptors (&Перед/&После/&Вместо/&ИзменениеИКонтроль).',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { path: z.string() },
    async run(input) {
      return cfeScanInterceptors(input.path);
    },
  }),
  defineTool({
    name: 'epf_init',
    family: 'xml',
    description: 'Scaffold a new external data processor (EPF) XML structure.',
    source: 'xml-builder',
    readOnly: false,
    inputShape: {
      outputDir: z.string(),
      name: z.string(),
      synonym: z.string().optional(),
      formatVersion: z.string().optional(),
    },
    async run(input) {
      return initExternalObject({ ...input, kind: 'epf' });
    },
  }),
  defineTool({
    name: 'erf_init',
    family: 'xml',
    description: 'Scaffold a new external report (ERF) XML structure.',
    source: 'xml-builder',
    readOnly: false,
    inputShape: {
      outputDir: z.string(),
      name: z.string(),
      synonym: z.string().optional(),
      formatVersion: z.string().optional(),
    },
    async run(input) {
      return initExternalObject({ ...input, kind: 'erf' });
    },
  }),
  defineTool({
    name: 'epf_validate',
    family: 'xml',
    description: 'Validate an EPF or ERF root XML file and its companion directory.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { xmlPath: z.string() },
    async run(input) {
      return validateExternalObject(input.xmlPath);
    },
  }),
  defineTool({
    name: 'meta_types',
    family: 'xml',
    description: 'List all 44 supported 1C metadata object types.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: {},
    async run() {
      return ok({ count: METADATA_OBJECT_TYPES.length, types: METADATA_OBJECT_TYPES });
    },
  }),
  defineTool({
    name: 'meta_info',
    family: 'xml',
    description: 'Parse any 1C metadata object XML (Catalog, Document, Register, Enum, etc.) and summarize fields, tabular sections, forms, commands.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { xmlPath: z.string() },
    async run(input) {
      return metaInfo(input.xmlPath);
    },
  }),
  defineTool({
    name: 'meta_validate',
    family: 'xml',
    description: 'Validate a 1C metadata object XML file (name, uuid, duplicate fields).',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { xmlPath: z.string() },
    async run(input) {
      return metaValidate(input.xmlPath);
    },
  }),
  defineTool({
    name: 'form_info',
    family: 'xml',
    description: 'Parse a managed 1C Form.xml and return its elements tree, attributes, commands, events, and handlers.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { path: z.string().describe('Path to form directory or Ext/Form.xml') },
    async run(input) {
      return formInfo(input.path);
    },
  }),
  defineTool({
    name: 'form_validate',
    family: 'xml',
    description: 'Validate a managed 1C Form.xml and verify referenced event/command handlers exist in Form/Module.bsl.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { path: z.string() },
    async run(input) {
      return formValidate(input.path);
    },
  }),
  defineTool({
    name: 'role_info',
    family: 'xml',
    description: 'Parse a 1C role Rights.xml and summarize object permissions and RLS usage.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { xmlPath: z.string() },
    async run(input) {
      return roleInfo(input.xmlPath);
    },
  }),
  defineTool({
    name: 'skd_info',
    family: 'xml',
    description: 'Parse a 1C DataCompositionSchema (SKD/DCS) XML and summarize datasets, queries, parameters, and variants.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { xmlPath: z.string() },
    async run(input) {
      return skdInfo(input.xmlPath);
    },
  }),
  defineTool({
    name: 'subsystem_info',
    family: 'xml',
    description: 'Parse a 1C Subsystem XML and return its content objects and child subsystems.',
    source: 'xml-parser',
    readOnly: true,
    inputShape: { xmlPath: z.string() },
    async run(input) {
      return subsystemInfo(input.xmlPath);
    },
  }),

  defineTool({
    name: 'web_start',
    family: 'web',
    description: 'Start a Playwright browser session connected to a 1C web client URL.',
    source: 'web-playwright',
    readOnly: false,
    inputShape: {
      url: z.string().describe('Published 1C web client URL (e.g. http://localhost:8081/dev)'),
      session: z.string().optional().describe('Optional session name for parallel runs'),
      user: z.string().optional(),
      password: z.string().optional(),
      headless: z.boolean().optional(),
    },
    async run(input) {
      return webStartSession(input);
    },
  }),
  defineTool({
    name: 'web_status',
    family: 'web',
    description: 'Check readiness/status of a running 1C web client session.',
    source: 'web-playwright',
    readOnly: true,
    inputShape: { session: z.string().optional() },
    async run(input) {
      return webSessionStatus(input.session);
    },
  }),
  defineTool({
    name: 'web_sessions',
    family: 'web',
    description: 'List active 1C web client automation sessions.',
    source: 'web-playwright',
    readOnly: true,
    inputShape: {},
    async run() {
      return webListSessions();
    },
  }),
  defineTool({
    name: 'web_stop',
    family: 'web',
    description: 'Logout and stop a running 1C web client automation session.',
    source: 'web-playwright',
    readOnly: false,
    inputShape: { session: z.string().optional() },
    async run(input) {
      return webStopSession(input.session);
    },
  }),
  defineTool({
    name: 'web_shot',
    family: 'web',
    description: 'Take a PNG screenshot of a live 1C web client session.',
    source: 'web-playwright',
    readOnly: true,
    inputShape: { outputPath: z.string(), session: z.string().optional() },
    async run(input) {
      return webScreenshot(input.outputPath, input.session);
    },
  }),
  defineTool({
    name: 'web_exec',
    family: 'web',
    description: 'Execute JavaScript using 1C web-test API globals (navigateSection, openCommand, navigateLink, fillFields, clickElement, getFormState, readTable, etc.) against a live session.',
    source: 'web-playwright',
    readOnly: false,
    inputShape: {
      code: z.string().describe('Async JS body using 1C web-test API helpers'),
      session: z.string().optional(),
      timeoutMs: z.number().int().positive().optional(),
    },
    async run(input) {
      return webExecInline(input);
    },
  }),
  defineTool({
    name: 'web_run',
    family: 'web',
    description: 'Autonomous one-shot web test: open 1C web client, run script file, close browser.',
    source: 'web-playwright',
    readOnly: false,
    inputShape: {
      url: z.string(),
      scriptPath: z.string(),
      user: z.string().optional(),
      password: z.string().optional(),
      timeoutMin: z.number().int().positive().optional(),
    },
    async run(input) {
      return webRunScript(input);
    },
  }),
  defineTool({
    name: 'web_form_action',
    family: 'web',
    description: 'High-level 1C web form interaction: navigate to a section/command or metadata link, fill fields, click a button, and return resulting form state.',
    source: 'web-playwright',
    readOnly: false,
    inputShape: {
      session: z.string().optional(),
      section: z.string().optional().describe('Top-level section name (fuzzy match)'),
      command: z.string().optional().describe('Command name in section panel'),
      link: z.string().optional().describe('Direct metadata link (e.g. Документ.ЗаказКлиента)'),
      fields: z.record(z.string(), z.unknown()).optional().describe('Map of field label to value to fill'),
      click: z.string().optional().describe('Button/element caption to click after filling'),
      readState: z.boolean().optional().describe('Read and return form state after action (default true)'),
    },
    async run(input) {
      return webOpenAndFill({
        session: input.session,
        navigate: { section: input.section, command: input.command, link: input.link },
        fields: input.fields,
        click: input.click,
        readState: input.readState,
      });
    },
  }),

  defineTool({
    name: 'va_list_tools',
    family: 'vanessa',
    description: 'List the 44 live Vanessa Automation MCP tools accessible via va_call_tool (forms, tables, TestClient, OS windows, steps search, logs).',
    source: 'vanessa-mcp',
    readOnly: true,
    inputShape: {},
    async run() {
      return ok({ count: VANESSA_KNOWN_MCP_TOOLS.length, tools: VANESSA_KNOWN_MCP_TOOLS });
    },
  }),
  defineTool({
    name: 'va_start',
    family: 'vanessa',
    description: 'Start a Vanessa Automation session in 1C TestManager mode with MCP HTTP server enabled (requires client_mcp extension).',
    source: 'vanessa-mcp',
    readOnly: false,
    inputShape: {
      ...dbTargetFields,
      epfPath: z.string().optional().describe('Path to vanessa-automation-single.epf (defaults to config/VRUNNER_VANESSA_AUTOMATION_PATH)'),
      settingsPath: z.string().optional().describe('Optional VBParams settings JSON path'),
      host: z.string().optional(),
      port: z.number().int().positive().optional(),
      startTimeoutSec: z.number().int().positive().optional(),
    },
    async run(input) {
      const cfgRes = loadProjectConfig(input.projectDir ?? process.cwd());
      const cfg = cfgRes.ok ? cfgRes.value : undefined;
      const epfPath = input.epfPath ?? cfg?.vanessa?.epfPath;
      if (!epfPath) {
        return err('INVALID_INPUT', 'epfPath is required (or set vanessa.epfPath / VRUNNER_VANESSA_AUTOMATION_PATH).');
      }
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      return startVanessaSession({
        epfPath,
        db: r.value.opts.db,
        ibConnection: r.value.opts.ibConnection,
        user: r.value.opts.user,
        password: r.value.opts.password,
        v8path: r.value.opts.v8path,
        settingsPath: input.settingsPath ?? cfg?.vanessa?.settingsPath,
        host: input.host ?? cfg?.vanessa?.host,
        port: input.port ?? cfg?.vanessa?.port,
        startTimeoutSec: input.startTimeoutSec ?? cfg?.vanessa?.startTimeoutSec,
      });
    },
  }),
  defineTool({
    name: 'va_status',
    family: 'vanessa',
    description: 'Get state and latest test results from a running Vanessa Automation MCP session.',
    source: 'vanessa-mcp',
    readOnly: true,
    inputShape: {
      runId: z.string().optional(),
      host: z.string().optional(),
      port: z.number().int().positive().optional(),
      projectDir: z.string().optional(),
    },
    async run(input) {
      return getVanessaStatus(resolveVanessaEndpoint(input), input.runId);
    },
  }),
  defineTool({
    name: 'va_run_feature',
    family: 'vanessa',
    description: 'Run a Gherkin .feature file (or a single scenario by name) in a running Vanessa Automation MCP session.',
    source: 'vanessa-mcp',
    readOnly: false,
    inputShape: {
      featurePath: z.string(),
      scenario: z.string().optional(),
      wait: z.boolean().optional(),
      host: z.string().optional(),
      port: z.number().int().positive().optional(),
      timeoutMs: z.number().int().positive().optional(),
      projectDir: z.string().optional(),
    },
    async run(input) {
      return runVanessaFeature(resolveVanessaEndpoint(input), {
        featurePath: input.featurePath,
        scenario: input.scenario,
        wait: input.wait,
        timeoutMs: input.timeoutMs,
      });
    },
  }),
  defineTool({
    name: 'va_stop',
    family: 'vanessa',
    description: 'Stop scenario execution in a running Vanessa Automation MCP session.',
    source: 'vanessa-mcp',
    readOnly: false,
    inputShape: {
      host: z.string().optional(),
      port: z.number().int().positive().optional(),
      projectDir: z.string().optional(),
    },
    async run(input) {
      return stopVanessaScenario(resolveVanessaEndpoint(input));
    },
  }),
  defineTool({
    name: 'va_call_tool',
    family: 'vanessa',
    description: 'Invoke any live Vanessa Automation MCP tool (e.g. get_form_analysis, execute_form_actions, manage_form_elements, get_table_data, find_form_elements, input_text_to_active_field).',
    source: 'vanessa-mcp',
    readOnly: false,
    inputShape: {
      toolName: z.string().describe('Vanessa MCP tool name (see va_list_tools)'),
      arguments: z.record(z.string(), z.unknown()).optional(),
      host: z.string().optional(),
      port: z.number().int().positive().optional(),
      timeoutMs: z.number().int().positive().optional(),
      projectDir: z.string().optional(),
    },
    async run(input) {
      return callVanessaMcpTool(resolveVanessaEndpoint(input), input.toolName, input.arguments ?? {});
    },
  }),
  defineTool({
    name: 'gherkin_parse',
    family: 'vanessa',
    description: 'Parse a Russian or English Vanessa Automation .feature file into structured scenarios, tags, steps, and line numbers.',
    source: 'gherkin-parser',
    readOnly: true,
    inputShape: { filePath: z.string() },
    async run(input) {
      return parseFeatureFile(input.filePath);
    },
  }),
  defineTool({
    name: 'gherkin_generate',
    family: 'vanessa',
    description: 'Generate a clean Russian or English Vanessa Automation .feature file text from structured scenarios.',
    source: 'gherkin-parser',
    readOnly: true,
    inputShape: {
      language: z.enum(['ru', 'en']).optional(),
      name: z.string(),
      tags: z.array(z.string()).optional(),
      background: z.array(z.string()).optional(),
      scenarios: z.array(
        z.object({
          name: z.string(),
          tags: z.array(z.string()).optional(),
          steps: z.array(z.string()),
        }),
      ),
    },
    async run(input) {
      return ok({ content: generateFeature(input) });
    },
  }),

  defineTool({
    name: 'tc_steps',
    family: 'testclient',
    description: 'List JSON actions for tc_run_scenario and Gherkin phrases for tc_run_feature.',
    source: 'testclient',
    readOnly: true,
    inputShape: {},
    async run() {
      return ok({ actions: TEST_ACTIONS, phrases: SUPPORTED_STEP_PHRASES });
    },
  }),
  defineTool({
    name: 'tc_start',
    family: 'testclient',
    description:
      'Start a 1C thin client in /TESTCLIENT mode and a TestManager connected to it. Both stay open: later tc_inspect / tc_run_scenario / tc_run_feature calls with this port run at once, without starting 1C again. Stop them with tc_stop.',
    source: 'testclient',
    readOnly: false,
    inputShape: {
      ...dbTargetFields,
      port: testRunFields.port,
      manager: z
        .boolean()
        .optional()
        .describe('Start the TestManager too (default true, false with startupDialogs). false: the first command starts it and must name the infobase and user'),
      params: z.string().optional().describe('Launch parameter of the client (/C), e.g. a test mode key of the configuration'),
      startupDialogs: z
        .boolean()
        .optional()
        .describe('Show login, password change and licence windows so that a person can answer them (default false: 1C exits instead)'),
      managerUser: z.string().optional().describe('Infobase user of the TestManager if it differs from "user", e.g. to test the rights of "user" but query data as an administrator'),
      managerPassword: z.string().optional().describe('Password of managerUser or secret://env/VAR'),
    },
    async run(input) {
      const r = resolveDbOptions(input);
      if (!r.ok) return r;
      const { port, manager, params, startupDialogs, managerUser, managerPassword } = input;
      return startTestSession({ ...r.value.opts, port, manager, params, startupDialogs, managerUser, managerPassword });
    },
  }),
  defineTool({
    name: 'tc_status',
    family: 'testclient',
    description: 'List running TestClients started by 1c-anything (port, pid, infobase) and the TestManagers connected to clients.',
    source: 'testclient',
    readOnly: true,
    inputShape: {},
    async run() {
      return ok({
        clients: listTestClients(),
        managers: listManagerSessions().map(({ port, pid, startedAt }) => ({ port, pid, startedAt })),
      });
    },
  }),
  defineTool({
    name: 'tc_stop',
    family: 'testclient',
    description: 'Stop a TestClient started by 1c-anything and its TestManager, by port.',
    source: 'testclient',
    readOnly: false,
    inputShape: { port: z.number().int().min(1024).max(65535) },
    async run(input) {
      return stopTestSession(input.port);
    },
  }),
  defineTool({
    name: 'tc_inspect',
    family: 'testclient',
    description:
      'Describe the current form of a running TestClient: usable elements (names, titles, values), open forms, user messages. "filter" finds an element by name or title, "full" returns hidden elements and groups too. Optionally open a navigation link first.',
    source: 'testclient',
    readOnly: false,
    inputShape: {
      ...dbTargetFields,
      port: testRunFields.port,
      link: z.string().optional().describe('Navigation link to open first, e.g. e1cib/list/Документ.Имя'),
      title: z.string().optional().describe('Form title to wait for and inspect'),
      filter: z.string().optional().describe('Part of an element name or title: return only matching elements, hidden ones too'),
      full: z.boolean().optional().describe('Return all elements; a large form gives over 100,000 characters'),
    },
    async run(input) {
      const r = resolveTestTarget({ ...input, startClient: false });
      if (!r.ok) return r;
      const plan = normalizePlan({
        steps: [
          ...(input.link ? [{ action: 'openLink', link: input.link }] : []),
          ...(input.title ? [{ action: 'waitForm', title: input.title }] : []),
          { action: 'inspectForm', filter: input.filter ?? '', full: input.full ?? false },
        ],
      });
      if (!plan.ok) return plan;
      const res = await runTestPlan({ ...r.value, plan: plan.value, port: input.port, startClient: false });
      return res.ok ? ok(res.value.report.scenarios[0]?.steps.at(-1)?.data) : res;
    },
  }),
  defineTool({
    name: 'tc_run_scenario',
    family: 'testclient',
    description: 'Run UI steps (open forms, fill fields and tables, click, assert) via native 1C TestManager → TestClient. No Vanessa needed. See tc_steps for actions.',
    source: 'testclient',
    readOnly: false,
    destructive: true,
    inputShape: {
      ...testRunFields,
      steps: z.array(testStepSchema).optional().describe('Steps of a single scenario'),
      scenarios: z.array(z.object({ name: z.string().optional(), steps: z.array(testStepSchema) })).optional(),
    },
    async run(input) {
      const plan = normalizePlan(input);
      if (!plan.ok) return plan;
      const r = resolveTestTarget(input);
      if (!r.ok) return r;
      return runTestPlan({
        ...r.value,
        plan: plan.value,
        port: input.port,
        startClient: input.startClient,
        stopClient: input.stopClient,
      });
    },
  }),
  defineTool({
    name: 'tc_run_feature',
    family: 'testclient',
    description: 'Run a Vanessa-style Russian .feature file via native 1C TestManager → TestClient. Unsupported steps are reported before anything is launched.',
    source: 'testclient',
    readOnly: false,
    destructive: true,
    inputShape: {
      ...testRunFields,
      featurePath: z.string(),
      scenario: z.string().optional().describe('Run only the scenario with this name'),
      dryRun: z.boolean().optional().describe('Only map steps to actions, do not launch 1C'),
    },
    async run(input) {
      const feature = parseFeatureFile(input.featurePath);
      if (!feature.ok) return feature;
      const plan = featureToPlan(feature.value, { scenario: input.scenario });
      if (!plan.ok) return plan;
      if (input.dryRun) return ok({ plan: plan.value });
      const r = resolveTestTarget(input);
      if (!r.ok) return r;
      return runTestPlan({
        ...r.value,
        plan: plan.value,
        port: input.port,
        startClient: input.startClient,
        stopClient: input.stopClient,
      });
    },
  }),

  defineTool({
    name: 'bsl_install',
    family: 'bsl',
    description:
      'Install BSL Language Server (1c-syntax, LGPL-3.0) from its official GitHub release: the application image with its own Java runtime, checked against the sha256 digest GitHub publishes. Installs into the per-user cache; an installed version is reused.',
    source: 'bsl-ls',
    readOnly: false,
    inputShape: {
      version: z.string().optional().describe('Release version, e.g. 1.0.7; default: the latest stable release'),
      prerelease: z.boolean().optional().describe('Take the newest release including release candidates'),
      force: z.boolean().optional().describe('Download again even if this version is installed'),
      timeoutMs: z.number().int().positive().optional(),
    },
    async run(input) {
      return installBslLs(input);
    },
  }),
  defineTool({
    name: 'bsl_status',
    family: 'bsl',
    description: 'Show installed BSL Language Server versions and which one bsl_lint uses (BSL_LS_PATH overrides the cache).',
    source: 'bsl-ls',
    readOnly: true,
    inputShape: { bslLsPath: z.string().optional() },
    async run(input) {
      return bslLsStatus(input.bslLsPath);
    },
  }),
  defineTool({
    name: 'bsl_lint',
    family: 'bsl',
    description:
      'Lint 1C code with BSL Language Server: a configuration / extension / EPF source directory or one .bsl module. Returns diagnostics (1-based lines) with the 1C standard clauses they check. Uses .bsl-language-server.json found next to or above the sources.',
    source: 'bsl-ls',
    readOnly: true,
    inputShape: {
      path: z.string().describe('Source directory (XML dump) or a single .bsl file'),
      files: z.array(z.string()).optional().describe('Report only these files or folders (relative to path)'),
      minSeverity: z.enum(['Error', 'Warning', 'Information', 'Hint']).optional(),
      maxDiagnostics: z.number().int().positive().max(5000).optional().describe('Default 200'),
      configuration: z.string().optional().describe('Path to .bsl-language-server.json'),
      bslLsPath: z.string().optional(),
      timeoutMs: z.number().int().positive().optional(),
    },
    async run(input) {
      return lintBsl(input);
    },
  }),
  defineTool({
    name: 'bsl_format',
    family: 'bsl',
    description: 'Format .bsl modules in place with BSL Language Server (indentation, keyword case). Rewrites files.',
    source: 'bsl-ls',
    readOnly: false,
    inputShape: {
      path: z.string().describe('A .bsl file or a directory'),
      bslLsPath: z.string().optional(),
      timeoutMs: z.number().int().positive().optional(),
    },
    async run(input) {
      return formatBsl(input);
    },
  }),
  defineTool({
    name: 'standards_search',
    family: 'standards',
    description:
      'Search the 1C development standards (texts of std* clauses from v8std) and ACC / BSLLS / EDT diagnostics by keywords, a standard number or a diagnostic code. Use before writing or reviewing 1C code; family: std | acc | bslls | v8-code-style.',
    source: 'standards-index',
    readOnly: true,
    inputShape: {
      query: z.string(),
      limit: z.number().int().positive().max(50).optional(),
      severity: z.string().optional(),
      family: z.string().optional(),
    },
    async run(input) {
      return searchStandards(input.query, {
        limit: input.limit,
        severity: input.severity,
        family: input.family,
      });
    },
  }),
  defineTool({
    name: 'standards_get',
    family: 'standards',
    description: 'Full text of a 1C development standard or one clause: "783", "std783" or "std783:1.1". Clauses list the diagnostics that check them.',
    source: 'standards-index',
    readOnly: true,
    inputShape: { ref: z.string().describe('Standard reference: 783, std783 or std783:1.1') },
    async run(input) {
      return getStandard(input.ref);
    },
  }),
  defineTool({
    name: 'standards_catalog',
    family: 'standards',
    description: 'Table of contents of the 1C development standards: id, title and section. Filter by a part of the section or title (e.g. "запрос", "форм", "Оформление модулей").',
    source: 'standards-index',
    readOnly: true,
    inputShape: {
      section: z.string().optional(),
      includeDeprecated: z.boolean().optional(),
    },
    async run(input) {
      return listStandards(input);
    },
  }),
  defineTool({
    name: 'standards_get_diagnostic',
    family: 'standards',
    description: 'Look up an ACC, EDT, or BSLLS diagnostic code; ACC results include the texts of the standard clauses they check.',
    source: 'standards-index',
    readOnly: true,
    inputShape: { code: z.string() },
    async run(input) {
      return getDiagnosticByCode(input.code);
    },
  }),
  defineTool({
    name: 'standards_sources',
    family: 'standards',
    description: 'List local 1C standards/diagnostic source catalogs and counts.',
    source: 'standards-index',
    readOnly: true,
    inputShape: {},
    async run() {
      return listStandardsSources();
    },
  }),
];

export const TOOL_MAP = new Map<string, ToolDefinition>(TOOL_REGISTRY.map((t) => [t.name, t]));

export async function executeTool(
  name: string,
  rawInput: unknown,
): Promise<ToolEnvelope<unknown>> {
  const startedAt = Date.now();
  const def = TOOL_MAP.get(name);
  if (!def) {
    return makeEnvelope(
      name,
      'config-loader',
      startedAt,
      err('NOT_FOUND', `Unknown tool: ${name}`, {
        remediation: `Run "1ca tools" to see all ${TOOL_REGISTRY.length} available tools.`,
      }),
    );
  }

  const schema = z.object(def.inputShape);
  const parsed = schema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return makeEnvelope(
      name,
      def.source,
      startedAt,
      err('INVALID_INPUT', `Invalid input for tool "${name}"`, {
        details: { issues: parsed.error.issues },
      }),
    );
  }

  try {
    const result = await def.run(parsed.data);
    return makeEnvelope(name, def.source, startedAt, result);
  } catch (cause) {
    return makeEnvelope(
      name,
      def.source,
      startedAt,
      err('EXECUTION_FAILED', `Unhandled error in tool "${name}"`, { cause }),
    );
  }
}
