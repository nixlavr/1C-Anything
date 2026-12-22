// `1ca setup`: one plan for the whole toolkit (MCP server, skills, BSL Language Server), applied after the
// user approves it and then verified. Agents run it as `npx 1c-anything@latest setup`: without a terminal the
// plan is printed and nothing changes until the command is repeated with --yes.

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { type Result, err, ok } from '../domain/index.js';
import { bslLsCacheDir, bslLsStatus, installBslLs, listBslLsInstallations, platformImage } from '../providers/bslls/index.js';
import { discover1CBinary } from '../providers/platform/discovery.js';
import {
  MCP_AGENT_CONFIGS,
  type McpLauncher,
  SKILL_PLATFORM_DIRS,
  installSkills,
  listBundledSkills,
  mcpLauncher,
  packageVersion,
  registerMcpForAgent,
  resolvePackageRoot,
} from './setup.js';

export const SETUP_AGENTS = Object.keys(MCP_AGENT_CONFIGS);

export interface SetupAction {
  readonly id: 'mcp' | 'skills' | 'bsl';
  readonly title: string;
  readonly target: string;
  readonly note?: string;
}

export interface SetupPlan {
  readonly version: string;
  readonly agent: string;
  readonly agentDetectedBy: string;
  readonly projectDir: string;
  readonly launcher: McpLauncher;
  readonly actions: readonly SetupAction[];
  readonly skipped: readonly { readonly id: SetupAction['id']; readonly reason: string }[];
  /** The command that applies exactly this plan without asking again. */
  readonly applyCommand: string;
}

export interface SetupOptions {
  readonly agent?: string;
  readonly projectDir?: string;
  readonly skills?: boolean;
  readonly bsl?: boolean;
  readonly env?: NodeJS.ProcessEnv;
}

/** Which coding agent runs this command: its environment first, then the configs already in the project. */
export function detectAgent(projectDir: string, env: NodeJS.ProcessEnv = process.env): { readonly agent: string; readonly by: string } {
  if (env.CLAUDECODE) return { agent: 'claude-code', by: 'CLAUDECODE' };
  if (env.CURSOR_TRACE_ID || env.CURSOR_AGENT) return { agent: 'cursor', by: env.CURSOR_TRACE_ID ? 'CURSOR_TRACE_ID' : 'CURSOR_AGENT' };
  if (env.GEMINI_CLI) return { agent: 'gemini', by: 'GEMINI_CLI' };
  if (env.OPENCODE) return { agent: 'opencode', by: 'OPENCODE' };
  const present: readonly [string, string][] = [
    ['.mcp.json', 'claude-code'],
    ['.claude', 'claude-code'],
    ['.cursor', 'cursor'],
    ['.gemini', 'gemini'],
    ['opencode.json', 'opencode'],
    ['.vscode/mcp.json', 'vscode'],
  ];
  for (const [file, agent] of present) if (existsSync(join(projectDir, file))) return { agent, by: file };
  if (env.TERM_PROGRAM === 'vscode') return { agent: 'vscode', by: 'TERM_PROGRAM=vscode' };
  return { agent: 'claude-code', by: 'default' };
}

export function planSetup(options: SetupOptions = {}): Result<SetupPlan> {
  const projectDir = resolve(options.projectDir ?? process.cwd());
  const detected = options.agent ? { agent: options.agent, by: '--agent' } : detectAgent(projectDir, options.env);
  const spec = MCP_AGENT_CONFIGS[detected.agent];
  if (!spec) {
    return err('INVALID_INPUT', `Unsupported agent: ${detected.agent}`, { remediation: `Use --agent with one of: ${SETUP_AGENTS.join(', ')}.` });
  }
  const launcher = mcpLauncher();
  const actions: SetupAction[] = [];
  const skipped: { id: SetupAction['id']; reason: string }[] = [];

  actions.push({
    id: 'mcp',
    title: 'Register the 1c-anything MCP server',
    target: join(projectDir, spec.file),
    note: `${existsSync(join(projectDir, spec.file)) ? 'adds one entry, the current file is kept as .bak' : 'new file'}; starts as: ${[launcher.command, ...launcher.args].join(' ')}`,
  });

  const skillDir = SKILL_PLATFORM_DIRS[detected.agent] ?? SKILL_PLATFORM_DIRS.agents;
  if (options.skills === false) skipped.push({ id: 'skills', reason: '--no-skills' });
  else {
    const skills = listBundledSkills();
    actions.push({ id: 'skills', title: `Install ${skills.length} agent skills`, target: join(projectDir, skillDir), note: skills.join(', ') });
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

  const flags = [`--agent ${detected.agent}`, options.skills === false ? '--no-skills' : '', options.bsl === false ? '--no-bsl' : '', '--yes']
    .filter(Boolean)
    .join(' ');
  const runner = launcher.kind === 'npx' ? `npx 1c-anything@${packageVersion()}` : '1ca';
  return ok({
    version: packageVersion(),
    agent: detected.agent,
    agentDetectedBy: detected.by,
    projectDir,
    launcher,
    actions,
    skipped,
    applyCommand: `${runner} setup ${flags}${options.projectDir ? ` --project-dir ${JSON.stringify(projectDir)}` : ''}`,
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
      const res = registerMcpForAgent(plan.agent, plan.projectDir, plan.launcher);
      record(res.ok ? { id: 'mcp', ok: true, detail: res.value.configPath } : { id: 'mcp', ok: false, detail: res.error.message });
    } else if (action.id === 'skills') {
      const platform = SKILL_PLATFORM_DIRS[plan.agent] ? plan.agent : 'agents';
      const res = installSkills(platform, plan.projectDir);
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

function readMcpEntry(agent: string, projectDir: string): unknown {
  const spec = MCP_AGENT_CONFIGS[agent];
  const config = JSON.parse(readFileSync(join(projectDir, spec.file), 'utf8')) as Record<string, Record<string, unknown> | undefined>;
  const section = spec.format === 'vscode' ? config.servers : spec.format === 'opencode' ? config.mcp : config.mcpServers;
  return section?.['1c-anything'];
}

/** Starts this copy's MCP server over stdio, as an agent would, and counts its tools. */
export async function probeMcpServer(timeoutMs = 30_000): Promise<Result<{ readonly tools: number; readonly server: string }>> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(resolvePackageRoot(), 'bin', '1ca.mjs'), 'mcp'],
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
  plan: Pick<SetupPlan, 'agent' | 'projectDir' | 'launcher'>,
  expectedTools: number,
  options: { readonly bsl?: boolean; readonly skills?: boolean } = {},
): Promise<readonly VerifyCheck[]> {
  const checks: VerifyCheck[] = [];
  const spec = MCP_AGENT_CONFIGS[plan.agent];
  try {
    const entry = readMcpEntry(plan.agent, plan.projectDir) as { command?: unknown; args?: unknown } | undefined;
    const command = Array.isArray(entry?.command) ? entry.command.join(' ') : [entry?.command, ...((entry?.args as string[]) ?? [])].join(' ');
    checks.push(
      entry
        ? { id: 'mcp-config', ok: true, required: true, detail: `${spec.file}: ${command}` }
        : { id: 'mcp-config', ok: false, required: true, detail: `${spec.file} has no "1c-anything" server` },
    );
  } catch (cause) {
    checks.push({ id: 'mcp-config', ok: false, required: true, detail: `${spec.file}: ${cause instanceof Error ? cause.message : String(cause)}` });
  }

  const probe = await probeMcpServer();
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

  if (options.skills !== false) {
    const dir = join(plan.projectDir, SKILL_PLATFORM_DIRS[plan.agent] ?? SKILL_PLATFORM_DIRS.agents);
    const missing = listBundledSkills().filter((s) => !existsSync(join(dir, s, 'SKILL.md')));
    checks.push({
      id: 'skills',
      ok: missing.length === 0,
      required: true,
      detail: missing.length ? `missing in ${dir}: ${missing.join(', ')}` : `${listBundledSkills().length} skills in ${dir}`,
    });
  }

  if (options.bsl !== false) {
    const status = await bslLsStatus();
    const active = status.ok ? status.value.active : undefined;
    const runs = Boolean(active && !active.version.startsWith('not starting'));
    checks.push({ id: 'bsl', ok: runs, required: true, detail: active ? `${active.version} (${active.command})` : 'not installed: 1ca bsl install' });
  }

  const designer = discover1CBinary('designer');
  const thin = discover1CBinary('thinClient');
  checks.push({
    id: 'platform',
    ok: Boolean(designer || thin),
    required: false,
    detail:
      designer || thin
        ? [designer, thin].filter(Boolean).join(', ')
        : 'not found: XML, standards and the linter work; infobases and UI tests need 1C 8.3 (set V8PATH or v8path in .v8-project.json)',
  });
  return checks;
}

export function formatPlan(plan: SetupPlan): string {
  const lines = [
    `1C-Anything ${plan.version} setup plan`,
    `  Agent:   ${plan.agent} (${plan.agentDetectedBy === '--agent' ? 'chosen with --agent' : `detected by ${plan.agentDetectedBy}`}; another one: --agent ${SETUP_AGENTS.join('|')})`,
    `  Project: ${plan.projectDir}`,
    '',
  ];
  plan.actions.forEach((a, i) => {
    lines.push(`  ${i + 1}. ${a.title}`, `     → ${a.target}`);
    if (a.note) lines.push(`     ${a.note}`);
  });
  if (!plan.actions.length) lines.push('  Nothing to change.');
  for (const s of plan.skipped) lines.push(`  –  ${s.id}: skipped, ${s.reason}`);
  return lines.join('\n');
}

export function formatChecks(checks: readonly VerifyCheck[]): string {
  return checks.map((c) => `  ${c.ok ? '✓' : c.required ? '✗' : '!'} ${c.id.padEnd(10)} ${c.detail}`).join('\n');
}
