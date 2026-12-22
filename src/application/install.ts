// `1ca setup`: one plan for the whole toolkit (MCP server, skills, BSL Language Server), applied after the
// user approves it and then verified. Agents run it as `npx 1c-anything@latest setup`: without a terminal the
// plan is printed and nothing changes until the command is repeated with --yes.
// With --global the MCP server and skills go to the agent's user-level config, for every project of the user;
// --v8path gives the 1C platform to the MCP server as V8PATH.

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { type Result, err, ok } from '../domain/index.js';
import { bslLsCacheDir, bslLsStatus, installBslLs, listBslLsInstallations, platformImage } from '../providers/bslls/index.js';
import { discover1CBinary, resolvePlatformPath } from '../providers/platform/discovery.js';
import {
  AGENT_ALIASES,
  AGENT_NOTES,
  MCP_AGENT_CONFIGS,
  type McpConfigFormat,
  type McpLauncher,
  SKILL_PLATFORM_DIRS,
  USER_LEVEL_AGENTS,
  agentTimeouts,
  globalAgentTarget,
  installSkillsInto,
  listBundledSkills,
  mcpEntryEnv,
  mcpLauncher,
  packageVersion,
  readMcpServerEntry,
  resolvePackageRoot,
  writeMcpServerEntry,
} from './setup.js';

export const SETUP_AGENTS = [...Object.keys(MCP_AGENT_CONFIGS), ...USER_LEVEL_AGENTS];

export interface SetupAction {
  readonly id: 'mcp' | 'skills' | 'bsl';
  readonly title: string;
  readonly target: string;
  readonly note?: string;
}

/** The 1C platform the MCP server will see, and where that comes from. */
export interface SetupPlatform {
  readonly found: boolean;
  readonly source: '--v8path' | 'MCP config' | 'V8PATH' | 'PATH' | 'none';
  readonly designer?: string;
  readonly thinClient?: string;
  readonly ibcmd?: string;
  readonly version?: string;
}

export interface SetupPlan {
  readonly version: string;
  readonly agent: string;
  readonly agentDetectedBy: string;
  /** `project`: the MCP config and skills of one project; `global`: the agent's user-level ones. */
  readonly scope: 'project' | 'global';
  /** The project for `project`, the home folder for `global`. */
  readonly projectDir: string;
  readonly mcpConfig: { readonly file: string; readonly format: McpConfigFormat };
  /** Undefined when the agent reads no skills from a folder (the Claude app). */
  readonly skillsDir?: string;
  readonly skillsPlatform?: string;
  /** Written to the MCP server entry as V8PATH (from --v8path). */
  readonly v8path?: string;
  readonly platform: SetupPlatform;
  readonly launcher: McpLauncher;
  readonly actions: readonly SetupAction[];
  readonly skipped: readonly { readonly id: SetupAction['id']; readonly reason: string }[];
  /** What to know about this agent. */
  readonly notes: readonly string[];
  /** The command that applies exactly this plan without asking again. */
  readonly applyCommand: string;
}

export interface SetupOptions {
  readonly agent?: string;
  readonly projectDir?: string;
  /** Set up the agent's user-level config: every project of the user. */
  readonly global?: boolean;
  /** 1C platform: the folder with 1cv8 / 1cv8c, the version folder above its bin, or a binary. */
  readonly v8path?: string;
  readonly skills?: boolean;
  readonly bsl?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  /** Home folder for --global; the user's own by default. */
  readonly home?: string;
}

/** Which coding agent runs this command: its environment first, then the configs already in the project. */
export function detectAgent(projectDir: string, env: NodeJS.ProcessEnv = process.env): { readonly agent: string; readonly by: string } {
  if (env.CLAUDECODE) return { agent: 'claude-code', by: 'CLAUDECODE' };
  if (env.CURSOR_TRACE_ID || env.CURSOR_AGENT) return { agent: 'cursor', by: env.CURSOR_TRACE_ID ? 'CURSOR_TRACE_ID' : 'CURSOR_AGENT' };
  if (env.GEMINI_CLI) return { agent: 'gemini', by: 'GEMINI_CLI' };
  if (env.OPENCODE) return { agent: 'opencode', by: 'OPENCODE' };
  for (const name of ['CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_CI']) if (env[name]) return { agent: 'codex', by: name };
  if (env.ANTIGRAVITY_AGENT) return { agent: 'antigravity', by: 'ANTIGRAVITY_AGENT' };
  if (env.COPILOT_CLI) return { agent: 'copilot', by: 'COPILOT_CLI' };
  const present: readonly [string, string][] = [
    ['.mcp.json', 'claude-code'],
    ['.claude', 'claude-code'],
    ['.cursor', 'cursor'],
    ['.gemini', 'gemini'],
    ['opencode.json', 'opencode'],
    ['.codex', 'codex'],
    ['.agents/mcp_config.json', 'antigravity'],
    ['.grok', 'grok'],
    ['.qwen', 'qwen'],
    ['.kimi-code', 'kimi'],
    ['.kiro', 'kiro'],
    ['.factory', 'droid'],
    ['.github/mcp.json', 'copilot'],
    ['.vscode/mcp.json', 'vscode'],
  ];
  for (const [file, agent] of present) if (existsSync(join(projectDir, file))) return { agent, by: file };
  if (env.TERM_PROGRAM === 'vscode') return { agent: 'vscode', by: 'TERM_PROGRAM=vscode' };
  return { agent: 'claude-code', by: 'default' };
}

/** V8PATH the agent already passes to the server, from an earlier setup. */
function registeredV8Path(file: string, format: McpConfigFormat): string | undefined {
  try {
    return existsSync(file) ? mcpEntryEnv(readMcpServerEntry(file, format), format).V8PATH : undefined;
  } catch {
    return undefined;
  }
}

/** Where the platform comes from when --v8path is not given: the MCP config, V8PATH, then PATH and the standard folders. */
function locatePlatform(candidates: readonly (readonly [SetupPlatform['source'], string | undefined])[]): SetupPlatform {
  for (const [source, path] of candidates) {
    if (!path) continue;
    const loc = resolvePlatformPath(path);
    if (loc.ok) return { found: true, source, designer: loc.value.designer, thinClient: loc.value.thinClient, ibcmd: loc.value.ibcmd, version: loc.value.version };
  }
  const designer = discover1CBinary('designer');
  const thinClient = discover1CBinary('thinClient');
  if (!designer && !thinClient) return { found: false, source: 'none' };
  const version = /(\d+\.\d+\.\d+\.\d+)/.exec(designer ?? thinClient ?? '')?.[1];
  return { found: true, source: 'PATH', designer, thinClient, version };
}

/** Quotes a path for the printed command only when the shell needs it. */
function shellArg(value: string): string {
  return /^[\w.:\\/@+-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
}

export function planSetup(options: SetupOptions = {}): Result<SetupPlan> {
  const env = options.env ?? process.env;
  if (options.global && options.projectDir) {
    return err('INVALID_INPUT', '--global and --project-dir exclude each other.', {
      remediation: 'Use --global for every project of this user, or --project-dir for one project.',
    });
  }
  const cwd = resolve(options.projectDir ?? process.cwd());
  const detected = options.agent ? { agent: AGENT_ALIASES[options.agent] ?? options.agent, by: '--agent' } : detectAgent(cwd, options.env);
  if (!SETUP_AGENTS.includes(detected.agent)) {
    return err('INVALID_INPUT', `Unsupported agent: ${detected.agent}`, { remediation: `Use --agent with one of: ${SETUP_AGENTS.join(', ')}.` });
  }
  const spec = MCP_AGENT_CONFIGS[detected.agent];
  if (!spec && options.projectDir) {
    return err('INVALID_INPUT', `${detected.agent} has no project config: its MCP servers live in the user config only.`, {
      remediation: 'Run setup without --project-dir.',
    });
  }

  const home = options.home ?? homedir();
  // An agent with no project config (the Claude app) is always set up at user level.
  const global = Boolean(options.global) || !spec;
  const scope = global ? 'global' : 'project';
  const projectDir = global ? home : cwd;
  let mcpConfig: SetupPlan['mcpConfig'];
  let skillsDir: string | undefined;
  let skillsPlatform: string | undefined;
  if (global || !spec) {
    const target = globalAgentTarget(detected.agent, home, process.platform, env);
    if (!target) return err('UNSUPPORTED', `No user-level config is known for ${detected.agent}.`, { remediation: 'Set it up per project with --project-dir.' });
    mcpConfig = { file: target.mcpFile, format: target.format };
    skillsDir = target.skillsDir;
    skillsPlatform = target.skillsPlatform;
  } else {
    mcpConfig = { file: join(projectDir, spec.file), format: spec.format };
    skillsPlatform = spec.skills ?? (SKILL_PLATFORM_DIRS[detected.agent] ? detected.agent : 'agents');
    skillsDir = join(projectDir, SKILL_PLATFORM_DIRS[skillsPlatform]);
  }

  let v8path: string | undefined;
  let platform: SetupPlatform;
  if (options.v8path !== undefined) {
    const loc = resolvePlatformPath(options.v8path);
    if (!loc.ok) return loc;
    v8path = loc.value.v8path;
    platform = { found: true, source: '--v8path', designer: loc.value.designer, thinClient: loc.value.thinClient, ibcmd: loc.value.ibcmd, version: loc.value.version };
  } else {
    platform = locatePlatform([
      ['MCP config', registeredV8Path(mcpConfig.file, mcpConfig.format)],
      ['V8PATH', env.V8PATH],
    ]);
  }

  // A user-level entry runs in every project, the 1c-anything checkout included: resolve npx from the home folder.
  const launcher = mcpLauncher(undefined, undefined, global ? { prefix: home } : {});
  const actions: SetupAction[] = [];
  const skipped: { id: SetupAction['id']; reason: string }[] = [];

  actions.push({
    id: 'mcp',
    title: `Register the 1c-anything MCP server${!spec ? ` in ${detected.agent}` : global ? ' for every project of this user' : ''}`,
    target: mcpConfig.file,
    note:
      `${existsSync(mcpConfig.file) ? 'adds one entry, the current file is kept as .bak' : 'new file'}; starts as: ${[launcher.command, ...launcher.args].map(shellArg).join(' ')}` +
      (v8path ? `; env V8PATH=${v8path}` : ''),
  });

  if (options.skills === false) skipped.push({ id: 'skills', reason: '--no-skills' });
  else if (!skillsDir) skipped.push({ id: 'skills', reason: `${detected.agent} reads no skills from a folder` });
  else {
    const skills = listBundledSkills();
    actions.push({ id: 'skills', title: `Install ${skills.length} agent skills`, target: skillsDir, note: skills.join(', ') });
  }

  if (options.bsl === false) skipped.push({ id: 'bsl', reason: '--no-bsl' });
  else {
    const installed = listBslLsInstallations()[0];
    if (installed) skipped.push({ id: 'bsl', reason: `BSL Language Server ${installed.version} is already installed` });
    else {
      const { asset } = platformImage();
      actions.push({
        id: 'bsl',
        title: 'Install BSL Language Server (linter) from its latest GitHub release',
        target: bslLsCacheDir(),
        note: `downloads ${asset} (about 170 MB) from github.com/1c-syntax/bsl-language-server, checks its sha256; Java is bundled`,
      });
    }
  }

  const flags = [
    `--agent ${detected.agent}`,
    options.global ? '--global' : '',
    options.skills === false ? '--no-skills' : '',
    options.bsl === false ? '--no-bsl' : '',
    '--yes',
    options.projectDir ? `--project-dir ${shellArg(projectDir)}` : '',
    v8path ? `--v8path ${shellArg(v8path)}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const runner = launcher.kind === 'npx' ? `npx 1c-anything@${packageVersion()}` : '1ca';
  return ok({
    version: packageVersion(),
    agent: detected.agent,
    agentDetectedBy: detected.by,
    scope,
    projectDir,
    mcpConfig,
    skillsDir,
    skillsPlatform,
    v8path,
    platform,
    launcher,
    actions,
    skipped,
    notes: [scope === 'project' ? AGENT_NOTES[detected.agent]?.project : undefined, AGENT_NOTES[detected.agent]?.always].filter((n) => n !== undefined),
    applyCommand: `${runner} setup ${flags}`,
  });
}

export interface SetupStepResult {
  readonly id: SetupAction['id'];
  readonly ok: boolean;
  readonly detail: string;
}

export async function applySetup(plan: SetupPlan, onStep: (step: SetupStepResult) => void = () => {}): Promise<readonly SetupStepResult[]> {
  const results: SetupStepResult[] = [];
  const record = (step: SetupStepResult) => {
    results.push(step);
    onStep(step);
  };
  for (const action of plan.actions) {
    if (action.id === 'mcp') {
      const res = writeMcpServerEntry(plan.mcpConfig.file, plan.mcpConfig.format, plan.launcher, plan.v8path ? { V8PATH: plan.v8path } : {}, agentTimeouts(plan.agent));
      record(
        res.ok
          ? { id: 'mcp', ok: true, detail: `${res.value.configPath}${plan.v8path ? ` (V8PATH=${plan.v8path})` : ''}` }
          : { id: 'mcp', ok: false, detail: res.error.message },
      );
    } else if (action.id === 'skills') {
      const res = installSkillsInto(action.target, plan.skillsPlatform ?? 'agents');
      record(res.ok ? { id: 'skills', ok: true, detail: `${res.value.installed.length} skills in ${res.value.targetDir}` } : { id: 'skills', ok: false, detail: res.error.message });
    } else {
      const res = await installBslLs();
      record(
        res.ok
          ? { id: 'bsl', ok: true, detail: `BSL Language Server ${res.value.version} (${res.value.executable})` }
          : { id: 'bsl', ok: false, detail: `${res.error.message}${res.error.remediation ? ` ${res.error.remediation}` : ''}` },
      );
    }
  }
  return results;
}

export interface VerifyCheck {
  readonly id: 'mcp-config' | 'mcp-server' | 'skills' | 'bsl' | 'platform';
  readonly ok: boolean;
  /** Informational checks never fail the setup. */
  readonly required: boolean;
  readonly detail: string;
}

/** Starts this copy's MCP server over stdio, as an agent would (with the entry's variables), and counts its tools. */
export async function probeMcpServer(
  timeoutMs = 30_000,
  env: Readonly<Record<string, string>> = {},
): Promise<Result<{ readonly tools: number; readonly server: string }>> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(resolvePackageRoot(), 'bin', '1ca.mjs'), 'mcp'],
    ...(Object.keys(env).length ? { env: { ...getDefaultEnvironment(), ...env } } : {}),
    stderr: 'pipe',
  });
  const client = new Client({ name: '1c-anything-setup-check', version: packageVersion() });
  const timer = setTimeout(() => void transport.close(), timeoutMs);
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const info = client.getServerVersion();
    return ok({ tools: tools.length, server: `${info?.name ?? '?'} ${info?.version ?? ''}`.trim() });
  } catch (cause) {
    return err('EXECUTION_FAILED', `The MCP server did not answer: ${cause instanceof Error ? cause.message : String(cause)}`);
  } finally {
    clearTimeout(timer);
    await client.close().catch(() => {});
  }
}

export async function verifySetup(
  plan: Pick<SetupPlan, 'agent' | 'scope' | 'mcpConfig' | 'skillsDir' | 'launcher' | 'v8path'>,
  expectedTools: number,
  options: { readonly bsl?: boolean; readonly skills?: boolean } = {},
): Promise<readonly VerifyCheck[]> {
  const checks: VerifyCheck[] = [];
  const { file, format } = plan.mcpConfig;
  const label = plan.scope === 'global' ? file : MCP_AGENT_CONFIGS[plan.agent].file;
  let entryEnv: Record<string, string> = {};
  try {
    const entry = readMcpServerEntry(file, format) as { command?: unknown; args?: unknown } | undefined;
    entryEnv = mcpEntryEnv(entry, format);
    const parts = Array.isArray(entry?.command) ? (entry.command as unknown[]) : [entry?.command, ...((entry?.args as unknown[]) ?? [])];
    const command = parts.map((p) => shellArg(String(p))).join(' ');
    checks.push(
      entry
        ? { id: 'mcp-config', ok: true, required: true, detail: `${label}: ${command}${entryEnv.V8PATH ? ` (V8PATH=${entryEnv.V8PATH})` : ''}` }
        : { id: 'mcp-config', ok: false, required: true, detail: `${label} has no "1c-anything" server` },
    );
  } catch (cause) {
    checks.push({ id: 'mcp-config', ok: false, required: true, detail: `${label}: ${cause instanceof Error ? cause.message : String(cause)}` });
  }

  const probe = await probeMcpServer(undefined, entryEnv);
  checks.push(
    probe.ok
      ? {
          id: 'mcp-server',
          ok: probe.value.tools === expectedTools,
          required: true,
          detail: `${probe.value.server} answers over stdio with ${probe.value.tools} tools${probe.value.tools === expectedTools ? '' : ` (expected ${expectedTools})`}`,
        }
      : { id: 'mcp-server', ok: false, required: true, detail: probe.error.message },
  );

  const skillsDir = plan.skillsDir;
  if (options.skills !== false && skillsDir) {
    const missing = listBundledSkills().filter((s) => !existsSync(join(skillsDir, s, 'SKILL.md')));
    checks.push({
      id: 'skills',
      ok: missing.length === 0,
      required: true,
      detail: missing.length ? `missing in ${skillsDir}: ${missing.join(', ')}` : `${listBundledSkills().length} skills in ${skillsDir}`,
    });
  }

  if (options.bsl !== false) {
    const status = await bslLsStatus();
    const active = status.ok ? status.value.active : undefined;
    const runs = Boolean(active && !active.version.startsWith('not starting'));
    checks.push({ id: 'bsl', ok: runs, required: true, detail: active ? `${active.version} (${active.command})` : 'not installed: 1ca bsl install' });
  }

  // The platform as the MCP server sees it: V8PATH of its entry first, as env_doctor and the infobase tools do.
  const v8path = entryEnv.V8PATH ?? plan.v8path ?? process.env.V8PATH;
  const designer = discover1CBinary('designer', v8path);
  const thin = discover1CBinary('thinClient', v8path);
  const exe = process.platform === 'win32' ? '.exe' : '';
  checks.push({
    id: 'platform',
    ok: Boolean(designer || thin),
    required: false,
    detail:
      designer || thin
        ? [designer, thin].filter(Boolean).join(', ')
        : `not found${v8path ? ` in V8PATH=${v8path}` : ''}: XML, standards and the linter work; infobases and UI tests need 1C 8.3 ` +
          `(run setup again with --v8path <folder with 1cv8${exe}>)`,
  });
  return checks;
}

function describePlatform(platform: SetupPlatform, v8path: string | undefined): string {
  const exe = process.platform === 'win32' ? '.exe' : '';
  if (!platform.found) return `not found: infobases and UI tests need 1C 8.3; add --v8path <folder with 1cv8${exe}>`;
  const bins = [platform.designer, platform.thinClient, platform.designer || platform.thinClient ? undefined : platform.ibcmd].filter(Boolean).join(', ');
  const from =
    platform.source === '--v8path'
      ? `--v8path, passed to the MCP server as V8PATH=${v8path}`
      : platform.source === 'MCP config'
        ? 'V8PATH of the registered MCP server, kept'
        : platform.source === 'V8PATH'
          ? 'V8PATH of this shell'
          : 'found in PATH or the standard folders';
  return `${platform.version ? `${platform.version} ` : ''}${bins} (${from})`;
}

export function formatPlan(plan: SetupPlan): string {
  const lines = [
    `1C-Anything ${plan.version} setup plan`,
    `  Agent:    ${plan.agent} (${plan.agentDetectedBy === '--agent' ? 'chosen with --agent' : `detected by ${plan.agentDetectedBy}`}; another one: --agent ${SETUP_AGENTS.join('|')})`,
    plan.scope === 'project'
      ? `  Project:  ${plan.projectDir} (every project: --global)`
      : MCP_AGENT_CONFIGS[plan.agent]
        ? '  Scope:    every project of this user (--global)'
        : `  Scope:    user level (${plan.agent} has no project config)`,
    `  Platform: ${describePlatform(plan.platform, plan.v8path)}`,
    '',
  ];
  plan.actions.forEach((a, i) => {
    lines.push(`  ${i + 1}. ${a.title}`, `     → ${a.target}`);
    if (a.note) lines.push(`     ${a.note}`);
  });
  if (!plan.actions.length) lines.push('  Nothing to change.');
  for (const s of plan.skipped) lines.push(`  –  ${s.id}: skipped, ${s.reason}`);
  for (const note of plan.notes) lines.push(`  !  ${note}`);
  return lines.join('\n');
}

export function formatChecks(checks: readonly VerifyCheck[]): string {
  return checks.map((c) => `  ${c.ok ? '✓' : c.required ? '✗' : '!'} ${c.id.padEnd(10)} ${c.detail}`).join('\n');
}
