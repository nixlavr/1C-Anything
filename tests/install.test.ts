import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applySetup, detectAgent, formatPlan, planSetup, verifySetup } from '../src/application/install.js';
import { mcpLauncher, packageVersion } from '../src/application/setup.js';
import { TOOL_REGISTRY } from '../src/contracts/index.js';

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
