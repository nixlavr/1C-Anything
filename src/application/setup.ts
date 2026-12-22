import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Result, err, ok } from '../domain/index.js';
import { readTomlServer, writeTomlServer } from './toml.js';

export const SKILL_PLATFORM_DIRS: Record<string, string> = {
  'claude-code': '.claude/skills',
  cursor: '.cursor/skills',
  codex: '.codex/skills',
  copilot: '.github/skills',
  gemini: '.gemini/skills',
  opencode: '.opencode/skills',
  windsurf: '.windsurf/skills',
  cline: '.cline/skills',
  roo: '.roo/skills',
  kilo: '.kilocode/skills',
  kiro: '.kiro/skills',
  augment: '.augment/skills',
  droid: '.factory/skills',
  agents: '.agents/skills',
};

/** `toml`: [mcp_servers.<name>] tables of Codex and Grok Build; `copilot`: mcpServers with the tool list Copilot CLI wants. */
export type McpConfigFormat = 'mcpServers' | 'vscode' | 'opencode' | 'copilot' | 'toml';

/**
 * Project-level MCP config of each agent. `skills` names the skills platform when it is not the agent itself: many agents
 * read the shared .agents/skills. Locations follow the client table of rea (https://github.com/morluto/rea, MIT).
 */
export const MCP_AGENT_CONFIGS: Record<string, { file: string; format: McpConfigFormat; skills?: string }> = {
  'claude-code': { file: '.mcp.json', format: 'mcpServers' },
  cursor: { file: '.cursor/mcp.json', format: 'mcpServers' },
  gemini: { file: '.gemini/settings.json', format: 'mcpServers' },
  vscode: { file: '.vscode/mcp.json', format: 'vscode' },
  opencode: { file: 'opencode.json', format: 'opencode' },
  codex: { file: '.codex/config.toml', format: 'toml', skills: 'agents' },
  antigravity: { file: '.agents/mcp_config.json', format: 'mcpServers', skills: 'agents' },
  grok: { file: '.grok/config.toml', format: 'toml', skills: 'agents' },
  copilot: { file: '.github/mcp.json', format: 'copilot' },
  qwen: { file: '.qwen/settings.json', format: 'mcpServers', skills: 'agents' },
  kimi: { file: '.kimi-code/mcp.json', format: 'mcpServers', skills: 'agents' },
  kiro: { file: '.kiro/settings/mcp.json', format: 'mcpServers' },
  droid: { file: '.factory/mcp.json', format: 'mcpServers' },
};

/** Other names people use for the same agent. The ChatGPT app and the Codex IDE extension share the config of Codex CLI. */
export const AGENT_ALIASES: Readonly<Record<string, string>> = {
  claude: 'claude-code',
  chatgpt: 'codex',
  'codex-cli': 'codex',
  'gemini-cli': 'gemini',
  'grok-build': 'grok',
  'copilot-cli': 'copilot',
  'qwen-code': 'qwen',
  'kimi-code': 'kimi',
  devin: 'windsurf',
  factory: 'droid',
};

/** What the user has to know or do besides restarting the agent. */
export const AGENT_NOTES: Readonly<Record<string, { readonly project?: string; readonly always?: string }>> = {
  codex: {
    project: 'Codex reads .codex/config.toml only in a project you marked as trusted; --global works everywhere',
    always: 'one config serves Codex CLI, its IDE extension and the ChatGPT desktop app; ChatGPT in a browser cannot start local servers',
  },
};

/**
 * Deadlines written when the user has none: the first npx start downloads the package, and dumping or loading an
 * infobase takes minutes, longer than some agents wait by default.
 */
const AGENT_TIMEOUTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  codex: { startup_timeout_sec: 60, tool_timeout_sec: 900 },
  grok: { startup_timeout_sec: 60 },
  antigravity: { timeoutSeconds: 900 },
  kimi: { startupTimeoutMs: 60_000, toolTimeoutMs: 900_000 },
};
export const agentTimeouts = (agent: string): Readonly<Record<string, number>> => AGENT_TIMEOUTS[agent] ?? {};

/** Where an agent keeps its MCP servers and skills for every project of the user. */
export interface GlobalAgentTarget {
  readonly mcpFile: string;
  readonly format: McpConfigFormat;
  /** Undefined when the agent reads no skills from a folder. */
  readonly skillsDir?: string;
  /** Recorded in the skills manifest. */
  readonly skillsPlatform?: string;
}

/**
 * Agents with no project-level MCP config: setup always writes their user-level one. The Claude app (its chats)
 * keeps local MCP servers in claude_desktop_config.json.
 */
export const USER_LEVEL_AGENTS: readonly string[] = ['claude-desktop', 'windsurf'];

export function globalAgentTarget(
  agent: string,
  home: string = homedir(),
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): GlobalAgentTarget | undefined {
  const xdgConfig = env.XDG_CONFIG_HOME || join(home, '.config');
  // Personal skills that several agents share.
  const shared = { skillsDir: join(home, '.agents', 'skills'), skillsPlatform: 'agents' };
  switch (agent) {
    case 'claude-code':
      // User scope of `claude mcp add --scope user`.
      return { mcpFile: join(home, '.claude.json'), format: 'mcpServers', skillsDir: join(home, '.claude', 'skills'), skillsPlatform: 'claude-code' };
    case 'cursor':
      return { mcpFile: join(home, '.cursor', 'mcp.json'), format: 'mcpServers', skillsDir: join(home, '.cursor', 'skills'), skillsPlatform: 'cursor' };
    case 'gemini':
      return { mcpFile: join(home, '.gemini', 'settings.json'), format: 'mcpServers', skillsDir: join(home, '.gemini', 'skills'), skillsPlatform: 'gemini' };
    case 'vscode': {
      // "MCP: Open User Configuration" — mcp.json in the user profile; personal skills of Copilot.
      const userDir =
        platform === 'win32'
          ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Code', 'User')
          : platform === 'darwin'
            ? join(home, 'Library', 'Application Support', 'Code', 'User')
            : join(xdgConfig, 'Code', 'User');
      return { mcpFile: join(userDir, 'mcp.json'), format: 'vscode', skillsDir: join(home, '.copilot', 'skills'), skillsPlatform: 'copilot' };
    }
    case 'opencode':
      return {
        mcpFile: join(xdgConfig, 'opencode', 'opencode.json'),
        format: 'opencode',
        skillsDir: join(xdgConfig, 'opencode', 'skills'),
        skillsPlatform: 'opencode',
      };
    case 'codex':
      return { mcpFile: join(env.CODEX_HOME || join(home, '.codex'), 'config.toml'), format: 'toml', ...shared };
    case 'antigravity': {
      const dir = join(home, '.gemini', 'config');
      return { mcpFile: join(dir, 'mcp_config.json'), format: 'mcpServers', skillsDir: join(dir, 'skills'), skillsPlatform: 'antigravity' };
    }
    case 'grok':
      return { mcpFile: join(env.GROK_HOME || join(home, '.grok'), 'config.toml'), format: 'toml', ...shared };
    case 'copilot': {
      const dir = env.COPILOT_HOME || join(home, '.copilot');
      return { mcpFile: join(dir, 'mcp-config.json'), format: 'copilot', skillsDir: join(dir, 'skills'), skillsPlatform: 'copilot' };
    }
    case 'qwen':
      return { mcpFile: join(env.QWEN_HOME || join(home, '.qwen'), 'settings.json'), format: 'mcpServers', ...shared };
    case 'kimi':
      return { mcpFile: join(env.KIMI_CODE_HOME || join(home, '.kimi-code'), 'mcp.json'), format: 'mcpServers', ...shared };
    case 'kiro': {
      const dir = env.KIRO_HOME || join(home, '.kiro');
      return { mcpFile: join(dir, 'settings', 'mcp.json'), format: 'mcpServers', skillsDir: join(dir, 'skills'), skillsPlatform: 'kiro' };
    }
    case 'droid':
      return { mcpFile: join(home, '.factory', 'mcp.json'), format: 'mcpServers', skillsDir: join(home, '.factory', 'skills'), skillsPlatform: 'droid' };
    case 'windsurf':
      // Windsurf became Devin Desktop and reads the config of Devin.
      return {
        mcpFile: join(platform === 'win32' ? env.APPDATA || join(home, 'AppData', 'Roaming') : xdgConfig, 'devin', 'mcp_config.json'),
        format: 'mcpServers',
        ...shared,
      };
    case 'claude-desktop': {
      // The file the app opens with Settings → Developer → Edit Config; the app also keeps its preferences there.
      const appDir =
        platform === 'win32'
          ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude')
          : platform === 'darwin'
            ? join(home, 'Library', 'Application Support', 'Claude')
            : join(xdgConfig, 'Claude');
      return { mcpFile: join(appDir, 'claude_desktop_config.json'), format: 'mcpServers' };
    }
    default:
      return undefined;
  }
}

const MANIFEST_NAME = '.1ca-skills.json';

export function resolvePackageRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, '..', '..'), resolve(here, '..'), process.cwd()];
  for (const c of candidates) {
    if (existsSync(join(c, 'package.json'))) return c;
  }
  return process.cwd();
}

export function listBundledSkills(): string[] {
  const skillsDir = join(resolvePackageRoot(), 'skills');
  if (!existsSync(skillsDir)) return [];
  return readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(skillsDir, d.name, 'SKILL.md')))
    .map((d) => d.name)
    .sort();
}

export function installSkills(
  platform: string,
  projectDir: string = process.cwd(),
): Result<{ readonly platform: string; readonly targetDir: string; readonly installed: readonly string[] }> {
  const relDir = SKILL_PLATFORM_DIRS[platform];
  if (!relDir) {
    return err('INVALID_INPUT', `Unsupported skills platform: ${platform}`, {
      details: { supported: Object.keys(SKILL_PLATFORM_DIRS) },
    });
  }
  return installSkillsInto(resolve(projectDir, relDir), platform);
}

/** Copies the bundled skills into a skills folder (a project's or the user's) and records them in its manifest. */
export function installSkillsInto(
  targetDir: string,
  platform: string,
): Result<{ readonly platform: string; readonly targetDir: string; readonly installed: readonly string[] }> {
  const sourceDir = join(resolvePackageRoot(), 'skills');
  if (!existsSync(sourceDir)) {
    return err('NOT_FOUND', `Bundled skills directory not found: ${sourceDir}`);
  }

  mkdirSync(targetDir, { recursive: true });

  const skills = listBundledSkills();
  for (const skill of skills) {
    const src = join(sourceDir, skill);
    const dst = join(targetDir, skill);
    rmSync(dst, { recursive: true, force: true });
    cpSync(src, dst, { recursive: true });
  }

  writeFileSync(
    join(targetDir, MANIFEST_NAME),
    JSON.stringify({ installedBy: '1c-anything', platform, skills, updatedAt: new Date().toISOString() }, null, 2) + '\n',
    'utf8',
  );

  return ok({ platform, targetDir, installed: skills });
}

export function uninstallSkills(
  platform: string,
  projectDir: string = process.cwd(),
): Result<{ readonly platform: string; readonly targetDir: string; readonly removed: readonly string[] }> {
  const relDir = SKILL_PLATFORM_DIRS[platform];
  if (!relDir) {
    return err('INVALID_INPUT', `Unsupported skills platform: ${platform}`);
  }
  const targetDir = resolve(projectDir, relDir);
  const manifestPath = join(targetDir, MANIFEST_NAME);
  if (!existsSync(manifestPath)) {
    return ok({ platform, targetDir, removed: [] });
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { skills?: string[] };
  const removed: string[] = [];
  for (const skill of manifest.skills ?? []) {
    const p = join(targetDir, skill);
    if (existsSync(p)) {
      rmSync(p, { recursive: true, force: true });
      removed.push(skill);
    }
  }
  rmSync(manifestPath, { force: true });
  return ok({ platform, targetDir, removed });
}

/** How an agent starts the MCP server: the package as npx runs it, or this copy run by Node. */
export interface McpLauncher {
  readonly command: string;
  readonly args: readonly string[];
  readonly kind: 'npx' | 'node';
}

export function packageVersion(): string {
  try {
    return (JSON.parse(readFileSync(join(resolvePackageRoot(), 'package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * A copy run by npx lives in the npx cache, which npm may clear: agents then start the published package with
 * npx, pinned to this version. A clone or a global install stays where it is and is started with Node directly.
 *
 * `prefix` (for a user-level config, which every project shares) makes npx resolve the package from that folder
 * instead of the agent's working directory: inside a checkout of 1c-anything itself npx takes the checkout for the
 * requested version, installs nothing and finds no `1c-anything` command, so the server never starts there.
 * The folder must exist; the home folder always does.
 */
export function mcpLauncher(
  root: string = resolvePackageRoot(),
  platform: NodeJS.Platform = process.platform,
  options: { readonly prefix?: string } = {},
): McpLauncher {
  if (/[\\/]_npx[\\/]/.test(root)) {
    const args = ['-y', ...(options.prefix ? ['--prefix', options.prefix] : []), `1c-anything@${packageVersion()}`, 'mcp'];
    return platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', ...args], kind: 'npx' } : { command: 'npx', args, kind: 'npx' };
  }
  return { command: 'node', args: [join(root, 'bin', '1ca.mjs'), 'mcp'], kind: 'node' };
}

export function registerMcpForAgent(
  agent: string,
  projectDir: string = process.cwd(),
  launcher: McpLauncher = mcpLauncher(),
  env: Readonly<Record<string, string>> = {},
): Result<{ readonly agent: string; readonly configPath: string; readonly backupPath?: string; readonly entry: Record<string, unknown> }> {
  const spec = MCP_AGENT_CONFIGS[agent];
  if (!spec) {
    return err('INVALID_INPUT', `Unsupported MCP agent: ${agent}`, {
      details: { supported: Object.keys(MCP_AGENT_CONFIGS) },
    });
  }
  const res = writeMcpServerEntry(resolve(projectDir, spec.file), spec.format, launcher, env, agentTimeouts(agent));
  return res.ok ? ok({ agent, ...res.value }) : res;
}

/** The `1c-anything` server section of an MCP config in any of the formats, or undefined. */
export function mcpServersSection(config: Record<string, unknown>, format: McpConfigFormat): Record<string, unknown> | undefined {
  const section = format === 'vscode' ? config.servers : format === 'opencode' ? config.mcp : config.mcpServers;
  return section && typeof section === 'object' ? (section as Record<string, unknown>) : undefined;
}

/** Environment variables of an MCP server entry: `env`, or `environment` in OpenCode. */
export function mcpEntryEnv(entry: unknown, format: McpConfigFormat): Record<string, string> {
  const raw = (entry as Record<string, unknown> | undefined)?.[format === 'opencode' ? 'environment' : 'env'];
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

/**
 * Adds or replaces the `1c-anything` server in an MCP config file, keeping everything else in it (the file is
 * also kept as .bak). Variables the entry already has stay unless `env` sets them again, so running setup
 * again without --v8path keeps the platform chosen before. Other settings of the entry stay too (approvals, a disabled
 * flag); `timeouts` are added only when it has none.
 */
export function writeMcpServerEntry(
  configPath: string,
  format: McpConfigFormat,
  launcher: McpLauncher = mcpLauncher(),
  env: Readonly<Record<string, string>> = {},
  timeouts: Readonly<Record<string, number>> = {},
): Result<{ readonly configPath: string; readonly backupPath?: string; readonly entry: Record<string, unknown> }> {
  mkdirSync(dirname(configPath), { recursive: true });
  if (format === 'toml') return writeTomlEntry(configPath, launcher, env, timeouts);

  let existing: Record<string, unknown> = {};
  let backupPath: string | undefined;
  if (existsSync(configPath)) {
    const raw = readFileSync(configPath, 'utf8');
    try {
      existing = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch (cause) {
      return err('CONFIG_ERROR', `Existing config is not valid JSON: ${configPath}`, { cause });
    }
    backupPath = `${configPath}.bak`;
    writeFileSync(backupPath, raw, 'utf8');
  }

  const section = mcpServersSection(existing, format) ?? {};
  const mergedEnv = { ...mcpEntryEnv(section['1c-anything'], format), ...env };
  const withEnv = Object.keys(mergedEnv).length > 0;
  // What starts the server is replaced as a whole; an address of a remote server must not survive next to a command.
  const { command: _c, args: _a, env: _e, environment: _n, type: _t, url: _u, httpUrl: _h, serverUrl: _s, ...rest } = (section['1c-anything'] ?? {}) as Record<string, unknown>;
  const kept = { ...timeouts, ...rest };
  let entry: Record<string, unknown>;
  let updated: Record<string, unknown>;
  if (format === 'vscode') {
    entry = { type: 'stdio', command: launcher.command, args: [...launcher.args], ...(withEnv ? { env: mergedEnv } : {}), ...kept };
    updated = { ...existing, servers: { ...section, '1c-anything': entry } };
  } else if (format === 'opencode') {
    entry = { type: 'local', command: [launcher.command, ...launcher.args], enabled: true, ...(withEnv ? { environment: mergedEnv } : {}), ...kept };
    updated = { ...existing, mcp: { ...section, '1c-anything': entry } };
  } else {
    entry = {
      ...(format === 'copilot' ? { type: 'local' } : {}),
      command: launcher.command,
      args: [...launcher.args],
      ...(withEnv ? { env: mergedEnv } : {}),
      ...(format === 'copilot' ? { tools: ['*'] } : {}),
      ...kept,
    };
    updated = { ...existing, mcpServers: { ...section, '1c-anything': entry } };
  }

  writeFileSync(configPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
  return ok({ configPath, backupPath, entry });
}

function writeTomlEntry(
  configPath: string,
  launcher: McpLauncher,
  env: Readonly<Record<string, string>>,
  timeouts: Readonly<Record<string, number>>,
): Result<{ readonly configPath: string; readonly backupPath?: string; readonly entry: Record<string, unknown> }> {
  const raw = existsSync(configPath) ? readFileSync(configPath, 'utf8') : undefined;
  let updated: string;
  try {
    updated = writeTomlServer(raw ?? '', '1c-anything', { command: launcher.command, args: launcher.args, env }, timeouts);
  } catch (cause) {
    return err('CONFIG_ERROR', `Cannot edit ${configPath}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  const backupPath = raw === undefined ? undefined : `${configPath}.bak`;
  if (backupPath) writeFileSync(backupPath, raw as string, 'utf8');
  writeFileSync(configPath, updated, 'utf8');
  return ok({ configPath, backupPath, entry: { ...readTomlServer(updated, '1c-anything') } });
}

/** The `1c-anything` entry of an MCP config file, if the file has one. */
export function readMcpServerEntry(configPath: string, format: McpConfigFormat): unknown {
  if (format === 'toml') return readTomlServer(readFileSync(configPath, 'utf8'), '1c-anything');
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
  return mcpServersSection(config, format)?.['1c-anything'];
}

const STANDARDS_BLOCK_START = '<!-- 1c-anything:standards:start -->';
const STANDARDS_BLOCK_END = '<!-- 1c-anything:standards:end -->';

/** Instructions for any agent (AGENTS.md / CLAUDE.md) to follow the 1C development standards. */
export function standardsAgentsBlock(rules: string): string {
  return [
    STANDARDS_BLOCK_START,
    '## Стандарты разработки 1С',
    '',
    'Весь код 1С, запросы, формы и метаданные, которые пишет или меняет агент, должны соответствовать стандартам',
    'разработки 1С (https://its.1c.ru/db/v8std, практическое изложение https://v8std.ru).',
    '',
    '1. **До написания кода** найдите стандарты для каждого вида изменений: MCP-инструменты `standards_search`,',
    '   `standards_catalog`, `standards_get` сервера 1c-anything или CLI `1ca standards search|catalog|std`.',
    '2. **После написания** сверьте каждый изменённый метод с правилами ниже и найденными пунктами; исправьте',
    '   несоответствия до отчёта. Диагностики АПК/EDT/BSLLS объясняйте через `standards_get_diagnostic`.',
    '3. **В отчёте** ссылайтесь на пункты (`std783:1.3`) для неочевидных решений и называйте каждое отступление.',
    '4. Существующий код вне задачи не переформатируйте и не переименовывайте; о нарушениях в нём сообщайте.',
    '   Правила этого проекта (выше в этом файле) важнее стандартов.',
    '',
    rules.replace(/^# .*\n+/, '').replace(/^## /gm, '### ').trim(),
    STANDARDS_BLOCK_END,
    '',
  ].join('\n');
}

/** Adds the standards block to AGENTS.md (or another file) in a project, replacing an earlier copy. */
export function writeStandardsAgentsBlock(
  file: string,
  rules: string,
): Result<{ readonly path: string; readonly action: 'created' | 'updated' | 'appended' }> {
  const path = resolve(file);
  const block = standardsAgentsBlock(rules);
  try {
    if (!existsSync(path)) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `# Agent instructions\n\n${block}`, 'utf8');
      return ok({ path, action: 'created' });
    }
    const current = readFileSync(path, 'utf8');
    const start = current.indexOf(STANDARDS_BLOCK_START);
    const end = current.indexOf(STANDARDS_BLOCK_END);
    if (start >= 0 && end > start) {
      const after = current.slice(end + STANDARDS_BLOCK_END.length).replace(/^\r?\n/, '');
      writeFileSync(path, current.slice(0, start) + block + after, 'utf8');
      return ok({ path, action: 'updated' });
    }
    writeFileSync(path, `${current.replace(/\s*$/, '')}\n\n${block}`, 'utf8');
    return ok({ path, action: 'appended' });
  } catch (cause) {
    return err('IO_ERROR', `Failed to write ${path}.`, { cause });
  }
}
