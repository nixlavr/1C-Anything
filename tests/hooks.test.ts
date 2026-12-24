import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { processInput } from '../hooks/standards-reminder.mjs';

test('standards reminder: once per session, only for .bsl edits, can be switched off', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-hook-'));
  try {
    const opts = { throttleDir: dir };
    const edit = (file: string, session = 's1', cwd = dir) =>
      processInput({ tool_name: 'Edit', tool_input: { file_path: file }, session_id: session, cwd }, opts).stdout;

    assert.equal(edit('/src/Catalogs/Товары/Ext/ObjectModule.xml'), '');
    assert.equal(processInput({ tool_name: 'Read', tool_input: { file_path: '/m/Module.bsl' }, cwd: dir }, opts).stdout, '');
    const first = JSON.parse(edit('/src/CommonModules/Общий/Ext/Module.bsl'));
    assert.equal(first.hookSpecificOutput.hookEventName, 'PreToolUse');
    assert.match(first.hookSpecificOutput.additionalContext, /std783:1\.3/);
    assert.equal(edit('/src/CommonModules/Другой/Ext/Module.bsl'), '');
    assert.notEqual(edit('/x/Module.bsl', 's2'), '');

    const off = mkdtempSync(join(dir, 'project-'));
    writeFileSync(join(off, '.v8-project.json'), JSON.stringify({ standardsReminder: 'off' }));
    assert.equal(edit('/x/Module.bsl', 's3', off), '');

    // the script itself reads the event from stdin
    const session = `cli-${process.pid}-${Date.now()}`;
    try {
      const out = execFileSync(process.execPath, ['hooks/standards-reminder.mjs'], {
        input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'Module.bsl' }, session_id: session }),
        encoding: 'utf8',
      });
      assert.match(out, /1c-standards/);
    } finally {
      rmSync(join(tmpdir(), `1ca-standards-${session}`), { force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('impact reminder: once per module when an edit adds an interceptor, can be switched off', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-hook-'));
  try {
    const opts = { throttleDir: dir };
    const run = (file: string, toolInput: Record<string, unknown>, session = 'i1', cwd = dir) => {
      const out = processInput({ tool_name: 'Edit', tool_input: { file_path: file, ...toolInput }, session_id: session, cwd }, opts).stdout;
      return out ? (JSON.parse(out).hookSpecificOutput.additionalContext as string) : '';
    };
    const intercept = { new_string: '&После("ПередЗаписью")\nПроцедура Расш_ПередЗаписью(Отказ)\nКонецПроцедуры' };

    // the first .bsl edit gets the standards reminder only: no interceptor in it
    assert.doesNotMatch(run('/ext/Documents/Заказ/Ext/ObjectModule.bsl', { new_string: 'Процедура А()\nКонецПроцедуры' }), /1c-impact/);
    const first = run('/ext/Documents/Заказ/Ext/ObjectModule.bsl', intercept);
    assert.match(first, /1c-impact/);
    assert.match(first, /Влияние на типовую/);
    assert.doesNotMatch(first, /1c-standards\]/);
    assert.equal(run('/ext/Documents/Заказ/Ext/ObjectModule.bsl', intercept), '');
    // another module, the Write form, MultiEdit-style edits and the change-and-control annotation
    assert.match(run('/ext/CommonModules/М/Ext/Module.bsl', { content: '&ИзменениеИКонтроль("Сделать")\nПроцедура Расш_Сделать()' }), /1c-impact/);
    assert.match(run('/ext/Catalogs/К/Ext/ManagerModule.bsl', { edits: [{ new_string: '&Вместо ("Получить")' }] }), /1c-impact/);
    assert.equal(run('/ext/Catalogs/К/Ext/Form.xml', intercept), '');

    const off = mkdtempSync(join(dir, 'project-'));
    writeFileSync(join(off, '.v8-project.json'), JSON.stringify({ impactReminder: 'off' }));
    assert.doesNotMatch(run('/x/Module.bsl', intercept, 'i2', off), /1c-impact/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('standards block for AGENTS.md: created, then replaced in place, project text kept', async () => {
  const { writeStandardsAgentsBlock } = await import('../src/application/setup.js');
  const { readStandardsRules } = await import('../src/providers/standards/index.js');
  const rules = readStandardsRules();
  assert.ok(rules.ok);
  const dir = mkdtempSync(join(tmpdir(), '1ca-agents-'));
  try {
    const file = join(dir, 'AGENTS.md');
    writeFileSync(file, '# Проект\n\nСвои правила.\n');
    assert.equal(writeStandardsAgentsBlock(file, rules.value).ok && 'appended', 'appended');
    const again = writeStandardsAgentsBlock(file, rules.value);
    assert.ok(again.ok && again.value.action === 'updated');
    const text = readFileSync(file, 'utf8');
    assert.ok(text.startsWith('# Проект\n\nСвои правила.\n\n<!-- 1c-anything:standards:start -->'));
    assert.equal(text.split('1c-anything:standards:start').length, 2);
    assert.match(text, /### Транзакции/);
    const created = writeStandardsAgentsBlock(join(dir, 'new', 'CLAUDE.md'), rules.value);
    assert.ok(created.ok && created.value.action === 'created');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
