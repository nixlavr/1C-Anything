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

export function registerMcpForAgent(
  agent: string,
  projectDir: string = process.cwd(),
): Result<{ readonly agent: string; readonly configPath: string; readonly backupPath?: string; readonly entry: Record<string, unknown> }> {
  const spec = MCP_AGENT_CONFIGS[agent];
  if (!spec) {
    return err('INVALID_INPUT', `Unsupported MCP agent: ${agent}`, {
      details: { supported: Object.keys(MCP_AGENT_CONFIGS) },
    });
  }

  const binPath = join(resolvePackageRoot(), 'bin', '1ca.mjs');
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

  const serverEntry = { command: 'node', args: [binPath, 'mcp'] };
  let updated: Record<string, unknown>;
  if (spec.format === 'vscode') {
    const servers = (existing.servers as Record<string, unknown> | undefined) ?? {};
    updated = { ...existing, servers: { ...servers, '1c-anything': { type: 'stdio', ...serverEntry } } };
  } else if (spec.format === 'opencode') {
    const mcp = (existing.mcp as Record<string, unknown> | undefined) ?? {};
    updated = {
      ...existing,
      mcp: { ...mcp, '1c-anything': { type: 'local', command: ['node', binPath, 'mcp'], enabled: true } },
    };
  } else {
    const mcpServers = (existing.mcpServers as Record<string, unknown> | undefined) ?? {};
    updated = { ...existing, mcpServers: { ...mcpServers, '1c-anything': serverEntry } };
  }

  writeFileSync(configPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
  return ok({ agent, configPath, backupPath, entry: serverEntry });
}
