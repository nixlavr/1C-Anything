import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { SETUP_AGENTS, applySetup, detectAgent, formatPlan, planSetup } from '../src/application/install.js';
import { MCP_AGENT_CONFIGS, globalAgentTarget, mcpEntryEnv, readMcpServerEntry, writeMcpServerEntry } from '../src/application/setup.js';
import { readTomlServer, writeTomlServer } from '../src/application/toml.js';

const SERVER = { command: 'node', args: ['C:\\1C "x"\\1ca.mjs', 'mcp'] };
const NAME = '1c-anything';

const USER_CONFIG = `# my settings
model = "gpt-5"   # keep me
notify = [
  "a]", # not the end
  'b',
]
prompt = """
[mcp_servers.1c-anything]
command = "this is text, not a table"
"""

[projects."D:\\\\erp"]
trust_level = "trusted"

[mcp_servers.other]
command = "echo"
env = { A = "1" }

[features]
date = 2026-12-22 10:00:00
`;

test('toml: a new server is appended, the rest of the config stays byte for byte', () => {
  const out = writeTomlServer(USER_CONFIG, NAME, { ...SERVER, env: { V8PATH: 'C:\\1cv8\\bin' } }, { startup_timeout_sec: 60 });
  assert.ok(out.startsWith(USER_CONFIG.trimEnd()));
  assert.deepEqual(readTomlServer(out, NAME), { ...SERVER, env: { V8PATH: 'C:\\1cv8\\bin' } });
  assert.match(out, /\[mcp_servers\.1c-anything\]\ncommand = "node"\nargs = .*\nstartup_timeout_sec = 60\n\n\[mcp_servers\.1c-anything\.env\]\nV8PATH = /);
  assert.equal(readTomlServer(USER_CONFIG, NAME), undefined, 'text in a multiline string is not a table');
  assert.equal(writeTomlServer(out, NAME, SERVER, { startup_timeout_sec: 60 }), out, 'setting up again changes nothing');
  assert.ok(writeTomlServer('', NAME, SERVER).startsWith('[mcp_servers.1c-anything]\n'));
});

test('toml: an existing server is updated in place with the choices of the user', () => {
  const source = [
    '[mcp_servers."1c-anything"] # mine',
    'command = "npx"',
    'args = [',
    '  "-y", # old',
    '  "1c-anything@0.0.1",',
    ']',
    'tool_timeout_sec = 5000',
    'enabled_tools = ["env_doctor"]',
    '',
    '[mcp_servers.1c-anything.env]',
    'V8PATH = "old"',
    'KEEP = "yes"',
    '[mcp_servers.1c-anything.tools.db_load_dt]',
    'approval_mode = "prompt"',
    '',
  ].join('\r\n');
  const out = writeTomlServer(source, NAME, { ...SERVER, env: { V8PATH: 'new' } }, { tool_timeout_sec: 900 });
  assert.deepEqual(readTomlServer(out, NAME), { ...SERVER, env: { V8PATH: 'new', KEEP: 'yes' } });
  assert.match(out, /# mine\r\ncommand = "node"/);
  assert.match(out, /tool_timeout_sec = 5000\r\nenabled_tools = \["env_doctor"\]/);
  assert.match(out, /approval_mode = "prompt"/);
  assert.doesNotMatch(out, /0\.0\.1|900|"old"|[^\r]\n/);

  const inline = writeTomlServer('[mcp_servers.1c-anything]\ncommand = "x"\nenv = { "V8PATH" = "old", KEEP = "yes" }', NAME, { ...SERVER, env: { V8PATH: 'new' } });
  assert.deepEqual(readTomlServer(inline, NAME)?.env, { V8PATH: 'new', KEEP: 'yes' });
  const dotted = writeTomlServer('[mcp_servers.1c-anything]\ncommand = "x"\nenv.V8PATH = "old"\nenv.KEEP = "yes"\n', NAME, { ...SERVER, env: { V8PATH: 'new' } });
  assert.deepEqual(readTomlServer(dotted, NAME)?.env, { V8PATH: 'new', KEEP: 'yes' });
  assert.doesNotMatch(dotted, /\[mcp_servers\.1c-anything\.env\]/, 'env may not be defined twice');
});

test('toml: a config that cannot be edited safely is refused and left alone', () => {
  for (const source of [
    'mcp_servers = { a = { command = "x" } }',
    '[mcp_servers]\n1c-anything = { command = "x" }',
    '[mcp_servers]\n1c-anything.command = "x"',
    'mcp_servers.1c-anything.command = "x"',
    'a = "not closed',
    'a = ',
    '[a',
    'a = [1 2]',
  ]) {
    assert.throws(() => writeTomlServer(source, NAME, SERVER), /line \d/, source);
  }
  const dir = mkdtempSync(join(tmpdir(), '1ca-toml-'));
  try {
    const file = join(dir, 'config.toml');
    writeFileSync(file, 'a = "not closed');
    const res = writeMcpServerEntry(file, 'toml');
    assert.equal(res.ok ? '' : res.error.code, 'CONFIG_ERROR');
    assert.equal(readFileSync(file, 'utf8'), 'a = "not closed');
    assert.equal(existsSync(`${file}.bak`), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('agents: every agent can be set up for a project and for the user', async () => {
  const root = mkdtempSync(join(tmpdir(), '1ca-agents-'));
  try {
    for (const agent of SETUP_AGENTS) {
      for (const global of MCP_AGENT_CONFIGS[agent] ? [false, true] : [true]) {
        const home = join(root, agent, global ? 'home' : 'project');
        mkdirSync(home, { recursive: true });
        const env = { APPDATA: join(home, 'Roaming') };
        const planned = planSetup({ agent, home, env, bsl: false, ...(global ? { global } : { projectDir: home }) });
        assert.ok(planned.ok, `${agent}: ${planned.ok ? '' : planned.error.message}`);
        const { file, format } = planned.value.mcpConfig;
        assert.ok(file.startsWith(home), `${agent}: ${file}`);
        const steps = await applySetup(planned.value);
        assert.ok(steps.every((s) => s.ok), `${agent}: ${JSON.stringify(steps)}`);
        // An entry of an earlier version with a choice of the user, then setup again.
        const entry = readMcpServerEntry(file, format) as { command: string | string[]; args?: string[] };
        assert.equal([entry.command, entry.args ?? []].flat(2).at(-1), 'mcp', agent);
        const again = writeMcpServerEntry(file, format, undefined, { V8PATH: 'C:\\v8' });
        assert.ok(again.ok);
        assert.deepEqual(mcpEntryEnv(readMcpServerEntry(file, format), format), { V8PATH: 'C:\\v8' }, agent);
        if (planned.value.skillsDir) assert.ok(existsSync(join(planned.value.skillsDir, '1c-testclient', 'SKILL.md')), agent);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('agents: aliases, places, formats and detection', () => {
  const home = join('/home', 'u');
  const dir = mkdtempSync(join(tmpdir(), '1ca-agents-'));
  try {
    const chatgpt = planSetup({ agent: 'chatgpt', projectDir: dir, bsl: false });
    assert.ok(chatgpt.ok);
    assert.equal(chatgpt.value.agent, 'codex');
    assert.equal(chatgpt.value.mcpConfig.file, join(dir, '.codex', 'config.toml'));
    assert.equal(chatgpt.value.skillsDir, join(dir, '.agents', 'skills'));
    assert.match(formatPlan(chatgpt.value), /trusted[^]*ChatGPT desktop app/);
    assert.equal(planSetup({ agent: 'claude', projectDir: dir, bsl: false }).ok, true);

    const target = (agent: string, env = {}) => globalAgentTarget(agent, home, 'linux', env);
    assert.equal(target('codex', { CODEX_HOME: join('/c') })?.mcpFile, join('/c', 'config.toml'));
    assert.equal(target('grok')?.mcpFile, join(home, '.grok', 'config.toml'));
    assert.equal(target('antigravity')?.mcpFile, join(home, '.gemini', 'config', 'mcp_config.json'));
    assert.equal(target('antigravity')?.skillsDir, join(home, '.gemini', 'config', 'skills'));
    assert.equal(target('windsurf')?.mcpFile, join(home, '.config', 'devin', 'mcp_config.json'));

    const file = join(dir, 'mcp.json');
    writeFileSync(file, JSON.stringify({ mcpServers: { [NAME]: { url: 'http://old', disabled: true, tools: ['env_doctor'], env: { A: '1' } } } }));
    assert.ok(writeMcpServerEntry(file, 'copilot', { ...SERVER, kind: 'node' }).ok);
    assert.deepEqual(readMcpServerEntry(file, 'copilot'), { type: 'local', ...SERVER, env: { A: '1' }, tools: ['env_doctor'], disabled: true });

    assert.equal(detectAgent(dir, { CODEX_THREAD_ID: 'x' }).agent, 'codex');
    assert.equal(detectAgent(dir, { ANTIGRAVITY_AGENT: '1' }).agent, 'antigravity');
    mkdirSync(dirname(join(dir, '.grok', 'config.toml')), { recursive: true });
    assert.deepEqual(detectAgent(dir, {}), { agent: 'grok', by: '.grok' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
