import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  installSkills,
  listBundledSkills,
  registerMcpForAgent,
  uninstallSkills,
} from '../src/application/setup.js';
import { TOOL_REGISTRY, executeTool } from '../src/contracts/index.js';

test('contracts: registry has unique tool names and handles errors cleanly', async () => {
  const names = TOOL_REGISTRY.map((t) => t.name);
  assert.equal(names.length, new Set(names).size, 'Duplicate tool names found in TOOL_REGISTRY');
  assert.ok(names.length >= 50, `Expected >=50 unified tools, got ${names.length}`);

  const unknown = await executeTool('does_not_exist', {});
  assert.equal(unknown.ok, false);
  assert.equal(unknown.error?.code, 'NOT_FOUND');

  const badInput = await executeTool('standards_search', {});
  assert.equal(badInput.ok, false);
  assert.equal(badInput.error?.code, 'INVALID_INPUT');
});

test('setup: skills install/uninstall preserves third-party skills and MCP setup backs up config', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-setup-'));
  try {
    const customSkill = join(dir, '.claude', 'skills', 'my-custom-skill');
    mkdirSync(customSkill, { recursive: true });
    writeFileSync(join(customSkill, 'SKILL.md'), '# Custom', 'utf8');

    const bundled = listBundledSkills();
    assert.ok(bundled.includes('1c-anything'));

    const inst = installSkills('claude-code', dir);
    assert.equal(inst.ok, true);
    if (inst.ok) assert.ok(inst.value.installed.includes('1c-anything'));
    assert.ok(existsSync(join(dir, '.claude', 'skills', '1c-anything', 'SKILL.md')));

    const uninst = uninstallSkills('claude-code', dir);
    assert.equal(uninst.ok, true);
    assert.equal(existsSync(join(dir, '.claude', 'skills', '1c-anything')), false);
    assert.equal(existsSync(join(customSkill, 'SKILL.md')), true, 'Custom skill must remain untouched');

    writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { existing: { command: 'echo' } } }), 'utf8');
    const reg = registerMcpForAgent('claude-code', dir);
    assert.equal(reg.ok, true);
    if (!reg.ok) return;
    assert.ok(reg.value.backupPath && existsSync(reg.value.backupPath));
    const parsed = JSON.parse(readFileSync(reg.value.configPath, 'utf8'));
    assert.ok(parsed.mcpServers.existing, 'Existing MCP server must be preserved');
    assert.ok(parsed.mcpServers['1c-anything'], '1c-anything MCP server must be registered');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mcp: stdio server responds to initialize, tools/list, tools/call, and prompts/list', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(process.cwd(), 'bin', '1ca.mjs'), 'mcp'],
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);
  try {
    const tools = await client.listTools();
    assert.equal(tools.tools.length, TOOL_REGISTRY.length);
    assert.ok(tools.tools.some((t) => t.name === 'env_doctor'));
    assert.ok(tools.tools.some((t) => t.name === 'web_form_action'));
    assert.ok(tools.tools.some((t) => t.name === 'va_call_tool'));

    const callRes = await client.callTool({ name: 'standards_sources', arguments: {} });
    assert.equal(callRes.isError, false);
    const content = callRes.content as Array<{ type: string; text: string }>;
    const envelope = JSON.parse(content[0].text);
    assert.equal(envelope.ok, true);
    assert.ok(envelope.data.acc.count > 100);

    const prompts = await client.listPrompts();
    assert.ok(prompts.prompts.some((p) => p.name === '1c_develop_feature'));
    assert.match(client.getInstructions() ?? '', /1C development standards/);
    const rules = await client.getPrompt({ name: '1c_coding_standards' });
    const rulesText = (rules.messages[0].content as { text: string }).text;
    assert.match(rulesText, /std783:1\.3/);
    assert.match(rulesText, /TYPICAL-STYLE\.md/, 'the key rules point to the form style guide');
    assert.match(client.getInstructions() ?? '', /1c_form_style/);
    const forms = await client.getPrompt({ name: '1c_form_style' });
    const formsText = (forms.messages[0].content as { text: string }).text;
    for (const part of ['ЛеваяКолонка', 'ГруппаНомерДата', 'ИтогиФонГруппы', 'Подключаемый_ВыполнитьКоманду', 'ПраваяПанель']) {
      assert.ok(formsText.includes(part), `form style guide mentions ${part}`);
    }
  } finally {
    await client.close();
  }
});
