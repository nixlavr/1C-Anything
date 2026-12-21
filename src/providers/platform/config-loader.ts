import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  type DatabaseConfig,
  type ProjectConfig,
  type Result,
  err,
  ok,
  parseIbConnection,
} from '../../domain/index.js';

export function resolveSecretValue(value: string | undefined): string | undefined {
  if (!value) return value;
  if (value.startsWith('secret://env/')) {
    const varName = value.slice('secret://env/'.length);
    return process.env[varName];
  }
  return value;
}

function findUp(startDir: string, filenames: readonly string[]): string | null {
  let current = resolve(startDir);
  for (;;) {
    for (const filename of filenames) {
      const candidate = join(current, filename);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function loadProjectConfig(startDir: string = process.cwd()): Result<ProjectConfig> {
  const found = findUp(startDir, ['.v8-project.json', 'autumn-properties.json']);
  if (!found) {
    const envIb = process.env.VRUNNER_IBCONNECTION;
    const parsed = envIb ? parseIbConnection(envIb) : null;
    const dbs: DatabaseConfig[] = parsed
      ? [
          {
            id: 'default',
            name: 'Default (from VRUNNER_IBCONNECTION)',
            ...parsed,
            user: process.env.VRUNNER_DBUSER,
            password: process.env.VRUNNER_DBPWD,
          },
        ]
      : [];
    return ok({
      format: 'default',
      projectDir: resolve(startDir),
      v8path: process.env.V8PATH || process.env.VRUNNER_V8PATH,
      v8version: process.env.VRUNNER_V8VERSION,
      rawIbConnection: envIb,
      defaultDatabase: dbs[0]?.id,
      databases: dbs,
      vanessa: {
        epfPath: process.env.VRUNNER_VANESSA_AUTOMATION_PATH,
        port: process.env.VRUNNER_VANESSA_MCP_PORT ? Number(process.env.VRUNNER_VANESSA_MCP_PORT) : undefined,
      },
    });
  }

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(found, 'utf8')) as Record<string, unknown>;
  } catch (cause) {
    return err('CONFIG_ERROR', `Failed to parse config file: ${found}`, {
      remediation: 'Verify that the JSON syntax is valid.',
      cause,
    });
  }

  const projectDir = dirname(found);

  if (found.endsWith('autumn-properties.json')) {
    const vr = (raw.vrunner ?? raw) as Record<string, unknown>;
    const ibConnection = (vr.ibconnection as string | undefined) ?? process.env.VRUNNER_IBCONNECTION;
    const parsed = ibConnection ? parseIbConnection(ibConnection) : null;
    const dbs: DatabaseConfig[] = parsed
      ? [
          {
            id: 'default',
            name: 'vanessa-runner default',
            ...parsed,
            user: (vr.dbuser as string | undefined) ?? process.env.VRUNNER_DBUSER,
            password: (vr.dbpwd as string | undefined) ?? process.env.VRUNNER_DBPWD,
          },
        ]
      : [];

    const testSection = vr.test as Record<string, unknown> | undefined;
    const vanessaSection = testSection?.vanessa as Record<string, unknown> | undefined;
    return ok({
      sourceFile: found,
      format: 'autumn-properties',
      projectDir,
      v8version: (vr.v8version as string | undefined) ?? process.env.VRUNNER_V8VERSION,
      v8path: process.env.V8PATH || process.env.VRUNNER_V8PATH,
      rawIbConnection: ibConnection,
      defaultDatabase: dbs[0]?.id,
      databases: dbs,
      vanessa: {
        epfPath: (vanessaSection?.['vanessa-path'] as string | undefined) ?? process.env.VRUNNER_VANESSA_AUTOMATION_PATH,
        settingsPath: vanessaSection?.vanessasettings as string | undefined,
        port: (vanessaSection?.['mcp-port'] as number | undefined) ?? (process.env.VRUNNER_VANESSA_MCP_PORT ? Number(process.env.VRUNNER_VANESSA_MCP_PORT) : undefined),
      },
    });
  }

  const databasesRaw = Array.isArray(raw.databases) ? raw.databases : [];
  const databases: DatabaseConfig[] = databasesRaw.map((item) => {
    const entry = item as Record<string, unknown>;
    return {
      id: String(entry.id ?? ''),
      name: entry.name ? String(entry.name) : undefined,
      type: entry.type === 'server' ? 'server' : 'file',
      path: entry.path ? String(entry.path) : undefined,
      server: entry.server ? String(entry.server) : undefined,
      ref: entry.ref ? String(entry.ref) : undefined,
      v8path: entry.v8path ? String(entry.v8path) : undefined,
      user: entry.user ? String(entry.user) : undefined,
      password: entry.password !== undefined ? String(entry.password) : undefined,
      aliases: Array.isArray(entry.aliases) ? entry.aliases.map(String) : undefined,
      branches: Array.isArray(entry.branches) ? entry.branches.map(String) : undefined,
      configSrc: entry.configSrc ? String(entry.configSrc) : undefined,
      webUrl: entry.webUrl ? String(entry.webUrl) : undefined,
      repository: entry.repository as DatabaseConfig['repository'],
      extensions: Array.isArray(entry.extensions) ? (entry.extensions as DatabaseConfig['extensions']) : undefined,
    };
  });

  return ok({
    sourceFile: found,
    format: 'v8-project',
    projectDir,
    v8path: raw.v8path ? String(raw.v8path) : process.env.V8PATH,
    secureCommandLine: typeof raw.secureCommandLine === 'boolean' ? raw.secureCommandLine : undefined,
    defaultDatabase: raw.default ? String(raw.default) : databases[0]?.id,
    databases,
    webTest: raw.webTest as ProjectConfig['webTest'],
    webPath: raw.webPath ? String(raw.webPath) : undefined,
    ffmpegPath: raw.ffmpegPath ? String(raw.ffmpegPath) : undefined,
    tts: raw.tts as ProjectConfig['tts'],
    vanessa: raw.vanessa as ProjectConfig['vanessa'],
  });
}

export function resolveDatabase(config: ProjectConfig, idOrAlias?: string): Result<DatabaseConfig> {
  if (config.databases.length === 0) {
    return err('NOT_FOUND', 'No databases configured in project config.', {
      remediation: 'Create .v8-project.json or autumn-properties.json, or pass an explicit connection string (/F or /S).',
    });
  }
  const query = (idOrAlias || config.defaultDatabase || '').trim().toLowerCase();
  if (!query) {
    return ok(config.databases[0]);
  }
  const found = config.databases.find(
    (db) =>
      db.id.toLowerCase() === query ||
      db.name?.toLowerCase() === query ||
      db.aliases?.some((alias) => alias.toLowerCase() === query),
  );
  if (!found) {
    return err('NOT_FOUND', `Database "${idOrAlias}" not found in ${config.sourceFile ?? 'configuration'}.`, {
      details: { available: config.databases.map((d) => d.id) },
      remediation: `Use one of: ${config.databases.map((d) => d.id).join(', ')}`,
    });
  }
  return ok(found);
}
