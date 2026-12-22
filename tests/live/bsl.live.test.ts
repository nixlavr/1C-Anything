import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { executeTool } from '../../src/contracts/index.js';
import { resolveBslLs } from '../../src/providers/bslls/index.js';

// Needs BSL Language Server: `1ca bsl install` (downloads the release) or BSL_LS_PATH.
const skip = resolveBslLs().ok ? false : 'BSL Language Server is not installed (1ca bsl install)';

test('live BSL Language Server: lint finds standard violations, format rewrites the module', { skip }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-bsl-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const moduleDir = join(dir, 'CommonModules', 'Проверка', 'Ext');
  mkdirSync(moduleDir, { recursive: true });
  const module = join(moduleDir, 'Module.bsl');
  writeFileSync(
    module,
    '\uFEFFПроцедура ОбработкаПроверкиЗаполнения(Отказ, ПроверяемыеРеквизиты)\r\n' +
      'Отказ = Ложь;\r\n' +
      'если Истина тогда\r\nСообщить("ё");\r\nконецесли;\r\n' +
      'КонецПроцедуры\r\n',
  );

  const lint = await executeTool('bsl_lint', { path: dir, files: ['CommonModules'] });
  assert.ok(lint.ok, JSON.stringify(lint.error));
  const report = lint.data as { files: number; diagnostics: { code: string; standards?: string[]; line: number }[] };
  assert.equal(report.files, 1);
  const cancel = report.diagnostics.find((d) => d.code === 'UsingCancelParameter');
  assert.ok(cancel, JSON.stringify(report.diagnostics.map((d) => d.code)));
  assert.equal(cancel.line, 2);
  assert.deepEqual(cancel.standards, ['std686:1']);

  const single = await executeTool('bsl_lint', { path: module, minSeverity: 'Error' });
  assert.ok(single.ok);

  const formatted = await executeTool('bsl_format', { path: module });
  assert.ok(formatted.ok, JSON.stringify(formatted.error));
  assert.match(readFileSync(module, 'utf8'), /Если Истина Тогда/);
});
