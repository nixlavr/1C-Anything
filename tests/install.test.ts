import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SETUP_AGENTS, applySetup, detectAgent, formatPlan, planSetup, verifySetup } from '../src/application/install.js';
import { globalAgentTarget, mcpLauncher, packageVersion } from '../src/application/setup.js';
import { TOOL_REGISTRY } from '../src/contracts/index.js';
import { resolvePlatformPath } from '../src/providers/platform/discovery.js';

const EXE = process.platform === 'win32' ? '.exe' : '';

/** A fake 1C platform: <root>/8.3.27.2342/bin with empty 1cv8 and 1cv8c. */
function fakePlatform(root: string): { readonly version: string; readonly bin: string } {
  const version = join(root, '8.3.27.2342');
  const bin = join(version, 'bin');
  mkdirSync(bin, { recursive: true });
  for (const name of ['1cv8', '1cv8c']) writeFileSync(join(bin, `${name}${EXE}`), '');
  return { version, bin };
}

test('setup: the agent comes from its environment, then from the project', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-detect-'));
  try {
    assert.equal(detectAgent(dir, { CLAUDECODE: '1' }).agent, 'claude-code');
    assert.equal(detectAgent(dir, { CURSOR_TRACE_ID: 'x', TERM_PROGRAM: 'vscode' }).agent, 'cursor');
    assert.equal(detectAgent(dir, { GEMINI_CLI: '1' }).agent, 'gemini');
    assert.deepEqual(detectAgent(dir, {}), { agent: 'claude-code', by: 'default' });
    assert.equal(detectAgent(dir, { TERM_PROGRAM: 'vscode' }).agent, 'vscode');
    mkdirSync(join(dir, '.cursor'));
    assert.deepEqual(detectAgent(dir, { TERM_PROGRAM: 'vscode' }), { agent: 'cursor', by: '.cursor' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('setup: a copy in the npx cache registers the pinned package, a clone registers itself', () => {
  const version = packageVersion();
  assert.deepEqual(mcpLauncher('/home/u/.npm/_npx/ab12/node_modules/1c-anything', 'linux'), {
    command: 'npx',
    args: ['-y', `1c-anything@${version}`, 'mcp'],
    kind: 'npx',
  });
  assert.deepEqual(mcpLauncher('C:\\Users\\u\\AppData\\Local\\npm-cache\\_npx\\ab12\\node_modules\\1c-anything', 'win32').args, [
    '/c',
    'npx',
    '-y',
    `1c-anything@${version}`,
    'mcp',
  ]);
  const local = mcpLauncher('/src/1C-Anything', 'linux');
  assert.equal(local.kind, 'node');
  assert.deepEqual(local.args, [join('/src/1C-Anything', 'bin', '1ca.mjs'), 'mcp']);
});

test('setup: a user-level npx entry resolves the package from a fixed folder, not from the project it runs in', () => {
  const version = packageVersion();
  // Inside a checkout of 1c-anything npx would take the checkout for this version and find no command to run.
  assert.deepEqual(mcpLauncher('/home/u/.npm/_npx/ab12/node_modules/1c-anything', 'linux', { prefix: '/home/u' }).args, [
    '-y',
    '--prefix',
    '/home/u',
    `1c-anything@${version}`,
    'mcp',
  ]);
  assert.deepEqual(mcpLauncher('C:\\npm-cache\\_npx\\ab12\\node_modules\\1c-anything', 'win32', { prefix: 'C:\\Users\\Nix Lavr' }).args, [
    '/c',
    'npx',
    '-y',
    '--prefix',
    'C:\\Users\\Nix Lavr',
    `1c-anything@${version}`,
    'mcp',
  ]);
  assert.deepEqual(mcpLauncher('/src/1C-Anything', 'linux', { prefix: '/home/u' }).args, [join('/src/1C-Anything', 'bin', '1ca.mjs'), 'mcp'], 'a clone runs itself');
});

test('setup: plan, apply and verify in an empty project', async () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-setup-'));
  try {
    assert.equal(planSetup({ agent: 'nope', projectDir: dir }).ok, false);
    const planned = planSetup({ agent: 'cursor', projectDir: dir, bsl: false });
    assert.ok(planned.ok);
    const plan = planned.value;
    assert.deepEqual(plan.actions.map((a) => a.id), ['mcp', 'skills']);
    assert.deepEqual(plan.skipped, [{ id: 'bsl', reason: '--no-bsl' }]);
    assert.match(plan.applyCommand, /setup --agent cursor --no-bsl --yes --project-dir /);
    assert.match(formatPlan(plan), /1\. Register the 1c-anything MCP server\n {5}→ .*\.cursor[\\/]mcp\.json/);

    const steps = await applySetup(plan);
    assert.deepEqual(steps.map((s) => [s.id, s.ok]), [['mcp', true], ['skills', true]]);
    const checks = await verifySetup(plan, TOOL_REGISTRY.length, { bsl: false });
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]));
    assert.equal(byId['mcp-config'].ok, true, byId['mcp-config'].detail);
    assert.equal(byId['mcp-server'].ok, true, byId['mcp-server'].detail);
    assert.equal(byId.skills.ok, true, byId.skills.detail);
    assert.equal(byId.platform.required, false);
    assert.equal(byId.bsl, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('setup: a typed platform path becomes the folder with 1cv8 and 1cv8c', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-v8path-'));
  try {
    const { version, bin } = fakePlatform(dir);
    for (const input of [bin, version, join(bin, `1cv8${EXE}`), ` "${version}" `]) {
      const res = resolvePlatformPath(input);
      assert.ok(res.ok, `${input}: ${res.ok ? '' : res.error.message}`);
      assert.equal(res.value.v8path, bin);
      assert.equal(res.value.designer, join(bin, `1cv8${EXE}`));
      assert.equal(res.value.thinClient, join(bin, `1cv8c${EXE}`));
      assert.equal(res.value.version, '8.3.27.2342');
    }
    const ibcmd = join(bin, `ibcmd${EXE}`);
    writeFileSync(ibcmd, '');
    assert.deepEqual(resolvePlatformPath(ibcmd), { ok: true, value: { v8path: ibcmd, ibcmd, version: '8.3.27.2342' } });

    const missing = resolvePlatformPath(join(dir, 'nope'));
    assert.equal(missing.ok, false);
    assert.equal(missing.ok ? '' : missing.error.code, 'NOT_FOUND');
    assert.equal(resolvePlatformPath(dir).ok, false, 'a folder without the binaries is refused');
    assert.equal(resolvePlatformPath('').ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('setup: --global targets the user-level config of each agent', () => {
  const home = join('/home', 'u');
  assert.deepEqual(globalAgentTarget('claude-code', home, 'linux', {}), {
    mcpFile: join(home, '.claude.json'),
    format: 'mcpServers',
    skillsDir: join(home, '.claude', 'skills'),
    skillsPlatform: 'claude-code',
  });
  assert.equal(globalAgentTarget('cursor', home, 'linux', {})?.mcpFile, join(home, '.cursor', 'mcp.json'));
  assert.equal(globalAgentTarget('gemini', home, 'linux', {})?.skillsDir, join(home, '.gemini', 'skills'));
  assert.equal(globalAgentTarget('vscode', home, 'linux', {})?.mcpFile, join(home, '.config', 'Code', 'User', 'mcp.json'));
  assert.equal(globalAgentTarget('vscode', home, 'darwin', {})?.mcpFile, join(home, 'Library', 'Application Support', 'Code', 'User', 'mcp.json'));
  assert.equal(globalAgentTarget('vscode', home, 'win32', { APPDATA: join(home, 'Roaming') })?.mcpFile, join(home, 'Roaming', 'Code', 'User', 'mcp.json'));
  assert.equal(globalAgentTarget('vscode', home, 'linux', {})?.skillsDir, join(home, '.copilot', 'skills'));
  assert.equal(globalAgentTarget('opencode', home, 'linux', { XDG_CONFIG_HOME: join(home, 'cfg') })?.mcpFile, join(home, 'cfg', 'opencode', 'opencode.json'));
  assert.equal(globalAgentTarget('nope', home), undefined);
});

test('setup: the Claude app is set up in claude_desktop_config.json, at user level only and without skills', async () => {
  const home = mkdtempSync(join(tmpdir(), '1ca-home-'));
  try {
    const roaming = join(home, 'Roaming');
    assert.deepEqual(globalAgentTarget('claude-desktop', home, 'win32', { APPDATA: roaming }), {
      mcpFile: join(roaming, 'Claude', 'claude_desktop_config.json'),
      format: 'mcpServers',
    });
    assert.equal(globalAgentTarget('claude-desktop', home, 'darwin', {})?.mcpFile, join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'));
    assert.equal(globalAgentTarget('claude-desktop', home, 'linux', {})?.mcpFile, join(home, '.config', 'Claude', 'claude_desktop_config.json'));
    assert.ok(SETUP_AGENTS.includes('claude-desktop'));
    assert.equal(planSetup({ agent: 'claude-desktop', projectDir: home, home }).ok, false, 'the app has no project config');

    const env = { APPDATA: roaming, XDG_CONFIG_HOME: join(home, 'cfg') };
    const appConfig = globalAgentTarget('claude-desktop', home, process.platform, env)!.mcpFile;
    mkdirSync(join(appConfig, '..'), { recursive: true });
    // The app keeps its own preferences in the same file.
    writeFileSync(appConfig, JSON.stringify({ preferences: { sidebarMode: 'chat' }, mcpServers: { other: { command: 'echo' } } }, null, 2), 'utf8');
    const { bin } = fakePlatform(join(home, 'platforms'));

    const planned = planSetup({ agent: 'claude-desktop', home, env, v8path: bin, bsl: false });
    assert.ok(planned.ok, planned.ok ? '' : planned.error.message);
    const plan = planned.value;
    assert.deepEqual([plan.scope, plan.mcpConfig.file, plan.skillsDir], ['global', appConfig, undefined], 'user level without --global');
    assert.ok(plan.skipped.some((s) => s.id === 'skills' && /no skills/.test(s.reason)), JSON.stringify(plan.skipped));
    assert.deepEqual(plan.actions.map((a) => a.id), ['mcp']);
    assert.match(formatPlan(plan), /Scope: +user level \(claude-desktop has no project config\)/);

    const steps = await applySetup(plan);
    assert.deepEqual(steps.map((s) => [s.id, s.ok]), [['mcp', true]]);
    const written = JSON.parse(readFileSync(appConfig, 'utf8'));
    assert.deepEqual(written.preferences, { sidebarMode: 'chat' }, 'the app preferences are kept');
    assert.ok(written.mcpServers.other, 'other MCP servers are kept');
    assert.deepEqual(written.mcpServers['1c-anything'].env, { V8PATH: bin });

    const checks = await verifySetup(plan, TOOL_REGISTRY.length, { bsl: false });
    assert.deepEqual(checks.map((c) => [c.id, c.ok]), [['mcp-config', true], ['mcp-server', true], ['platform', true]], JSON.stringify(checks));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('setup: --global with --v8path writes the user-level config, keeps it on the next run and verifies the platform', async () => {
  const home = mkdtempSync(join(tmpdir(), '1ca-home-'));
  try {
    const { version, bin } = fakePlatform(join(home, 'platforms'));
    const userConfig = join(home, '.claude.json');
    writeFileSync(userConfig, JSON.stringify({ numStartups: 3, mcpServers: { other: { command: 'echo' } } }), 'utf8');

    assert.equal(planSetup({ agent: 'claude-code', global: true, projectDir: home, home }).ok, false, '--global excludes --project-dir');
    const bad = planSetup({ agent: 'claude-code', global: true, home, v8path: join(home, 'nope') });
    assert.equal(bad.ok, false, 'a wrong --v8path stops the plan');

    const planned = planSetup({ agent: 'claude-code', global: true, home, v8path: version, bsl: false });
    assert.ok(planned.ok, planned.ok ? '' : planned.error.message);
    const plan = planned.value;
    assert.equal(plan.scope, 'global');
    assert.equal(plan.mcpConfig.file, userConfig);
    assert.equal(plan.skillsDir, join(home, '.claude', 'skills'));
    assert.equal(plan.v8path, bin);
    assert.deepEqual([plan.platform.found, plan.platform.source, plan.platform.version], [true, '--v8path', '8.3.27.2342']);
    assert.match(plan.applyCommand, /setup --agent claude-code --global --no-bsl --yes --v8path /);
    assert.doesNotMatch(plan.applyCommand, /--project-dir/);
    const text = formatPlan(plan);
    assert.match(text, /Scope: +every project of this user/);
    assert.match(text, /Platform: 8\.3\.27\.2342 .*1cv8/);
    assert.match(text, /env V8PATH=/);

    const steps = await applySetup(plan);
    assert.deepEqual(steps.map((s) => [s.id, s.ok]), [['mcp', true], ['skills', true]]);
    const written = JSON.parse(readFileSync(userConfig, 'utf8'));
    assert.equal(written.numStartups, 3, 'the rest of the user config is kept');
    assert.ok(written.mcpServers.other, 'other MCP servers are kept');
    assert.deepEqual(written.mcpServers['1c-anything'].env, { V8PATH: bin });
    assert.ok(existsSync(`${userConfig}.bak`));
    assert.ok(existsSync(join(home, '.claude', 'skills', '1c-anything', 'SKILL.md')));

    const checks = await verifySetup(plan, TOOL_REGISTRY.length, { bsl: false });
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]));
    assert.equal(byId['mcp-config'].ok, true, byId['mcp-config'].detail);
    assert.match(byId['mcp-config'].detail, /V8PATH=/);
    assert.equal(byId['mcp-server'].ok, true, byId['mcp-server'].detail);
    assert.equal(byId.skills.ok, true, byId.skills.detail);
    assert.equal(byId.platform.ok, true, byId.platform.detail);
    assert.ok(byId.platform.detail.includes(join(bin, `1cv8${EXE}`)), byId.platform.detail);

    // Running setup again without --v8path keeps the platform registered before.
    const again = planSetup({ agent: 'claude-code', global: true, home, bsl: false, skills: false, env: {} });
    assert.ok(again.ok);
    assert.deepEqual([again.value.platform.found, again.value.platform.source, again.value.v8path], [true, 'MCP config', undefined]);
    await applySetup(again.value);
    assert.deepEqual(JSON.parse(readFileSync(userConfig, 'utf8')).mcpServers['1c-anything'].env, { V8PATH: bin });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
