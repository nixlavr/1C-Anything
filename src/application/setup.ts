import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Result, err, ok } from '../domain/index.js';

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
  agents: '.agents/skills',
};

export const MCP_AGENT_CONFIGS: Record<string, { file: string; format: 'mcpServers' | 'vscode' | 'opencode' }> = {
  'claude-code': { file: '.mcp.json', format: 'mcpServers' },
  cursor: { file: '.cursor/mcp.json', format: 'mcpServers' },
  gemini: { file: '.gemini/settings.json', format: 'mcpServers' },
  vscode: { file: '.vscode/mcp.json', format: 'vscode' },
  opencode: { file: 'opencode.json', format: 'opencode' },
};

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
  const sourceDir = join(resolvePackageRoot(), 'skills');
  if (!existsSync(sourceDir)) {
    return err('NOT_FOUND', `Bundled skills directory not found: ${sourceDir}`);
  }

  const targetDir = resolve(projectDir, relDir);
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
 */
export function mcpLauncher(root: string = resolvePackageRoot(), platform: NodeJS.Platform = process.platform): McpLauncher {
  if (/[\\/]_npx[\\/]/.test(root)) {
    const args = ['-y', `1c-anything@${packageVersion()}`, 'mcp'];
    return platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', ...args], kind: 'npx' } : { command: 'npx', args, kind: 'npx' };
  }
  return { command: 'node', args: [join(root, 'bin', '1ca.mjs'), 'mcp'], kind: 'node' };
}

export function registerMcpForAgent(
  agent: string,
  projectDir: string = process.cwd(),
  launcher: McpLauncher = mcpLauncher(),
): Result<{ readonly agent: string; readonly configPath: string; readonly backupPath?: string; readonly entry: Record<string, unknown> }> {
  const spec = MCP_AGENT_CONFIGS[agent];
  if (!spec) {
    return err('INVALID_INPUT', `Unsupported MCP agent: ${agent}`, {
      details: { supported: Object.keys(MCP_AGENT_CONFIGS) },
    });
  }

  const configPath = resolve(projectDir, spec.file);
  mkdirSync(dirname(configPath), { recursive: true });

  let existing: Record<string, unknown> = {};
  let backupPath: string | undefined;
  if (existsSync(configPath)) {
    const raw = readFileSync(configPath, 'utf8');
    backupPath = `${configPath}.bak`;
    writeFileSync(backupPath, raw, 'utf8');
    try {
      existing = JSON.parse(raw) as Record<string, unknown>;
    } catch (cause) {
      return err('CONFIG_ERROR', `Existing config is not valid JSON: ${configPath}`, { cause });
    }
  }

  const serverEntry = { command: launcher.command, args: [...launcher.args] };
  let updated: Record<string, unknown>;
  if (spec.format === 'vscode') {
    const servers = (existing.servers as Record<string, unknown> | undefined) ?? {};
    updated = { ...existing, servers: { ...servers, '1c-anything': { type: 'stdio', ...serverEntry } } };
  } else if (spec.format === 'opencode') {
    const mcp = (existing.mcp as Record<string, unknown> | undefined) ?? {};
    updated = {
      ...existing,
      mcp: { ...mcp, '1c-anything': { type: 'local', command: [launcher.command, ...launcher.args], enabled: true } },
    };
  } else {
    const mcpServers = (existing.mcpServers as Record<string, unknown> | undefined) ?? {};
    updated = { ...existing, mcpServers: { ...mcpServers, '1c-anything': serverEntry } };
  }

  writeFileSync(configPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
  return ok({ agent, configPath, backupPath, entry: serverEntry });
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
