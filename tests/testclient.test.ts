import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { executeTool } from '../src/contracts/index.js';
import {
  SUPPORTED_STEP_PHRASES,
  featureToPlan,
  isPortFree,
  normalizePlan,
  resolveTestManagerSourceDir,
  startTestClient,
  summarizeReport,
} from '../src/providers/testclient/index.js';
import { parseGherkinText } from '../src/providers/vanessa/gherkin.js';

function plan(text: string) {
  const feature = parseGherkinText(`Функционал: Ф\n${text}`);
  assert.ok(feature.ok);
  return featureToPlan(feature.value);
}

test('testclient: bundled example maps completely, outline is expanded', async () => {
  const res = await executeTool('tc_run_feature', { featurePath: 'examples/testclient/goods-receipt.feature', dryRun: true });
  assert.ok(res.ok, JSON.stringify(res.error));
  const { scenarios } = (res.data as { plan: { scenarios: { name: string; steps: Record<string, unknown>[] }[] } }).plan;
  assert.deepEqual(scenarios.map((s) => s.name), [
    'Создание номенклатуры Ноутбук Pro 14 #1',
    'Создание номенклатуры Монитор 27 4K #2',
    'Создание и проведение поступления через TestClient',
  ]);
  const outline = scenarios[1].steps;
  assert.equal(outline.find((x) => x.action === 'fill')?.value, 'Монитор 27 4K');
  assert.deepEqual(outline.find((x) => x.action === 'assertTable')?.rows, [{ Наименование: 'Монитор 27 4K' }]);
  const select = scenarios[2].steps.find((x) => x.action === 'select');
  assert.deepEqual([select?.value, select?.byString], ['Ноутбук Pro 14', true]);
});

test('testclient: steps that cannot be executed are rejected, never skipped', () => {
  const unsupported = plan('Сценарий: С\n\tИ я танцую');
  assert.equal(!unsupported.ok && unsupported.error.code, 'UNSUPPORTED');

  const notAStep = plan('Сценарий: С\n\tДано я закрываю текущее окно\n\tпросто текст');
  assert.match(JSON.stringify(notAStep), /Line 4: not a Gherkin step/);

  const strayTable = plan('Сценарий: С\n\tДано я закрываю текущее окно\n\t\t| а |\n\t\t| б |');
  assert.match(JSON.stringify(strayTable), /does not take a table/);

  assert.equal(plan('Сценарий: Пустой').ok, false);
  assert.equal(plan("Сценарий: С\n\tИ в таблице 'Т' я ввожу текст '1'").ok, false, 'no active field yet');
});

test('testclient: phrases map to actions with their parameters', () => {
  const res = plan(`Сценарий: С
	И в таблице "Т" я активизирую поле с именем "ТЦена"
	И в таблице "Т" я ввожу текст "100"
	И я снимаю флаг с именем "Услуга"
	И в панели разделов я выбираю "Склад"
	И в панели функций я выбираю "Остатки"
	И таблица "Т" стала равной:
		| 'Цена' |
		| '100'  |
	И в таблице "Т" количество строк по колонке "Цена" не меньше 150
	И запрос к базе 'ВЫБРАТЬ "а"' возвращает 1 строку
	И я жду открытия окна "Док (создание)" в течение 7 секунд`);
  assert.ok(res.ok, JSON.stringify(res));
  const steps = res.value.scenarios[0].steps.map(({ text: _t, line: _l, ...rest }) => rest);
  assert.deepEqual(steps, [
    { action: 'activate', table: 'Т', field: 'ТЦена' },
    { action: 'fill', table: 'Т', field: 'ТЦена', value: '100' },
    { action: 'setCheckbox', field: 'Услуга', checked: false },
    { action: 'selectCommand', section: 'Склад' },
    { action: 'selectCommand', command: 'Остатки' },
    { action: 'assertTable', table: 'Т', rows: [{ Цена: '100' }], exact: true },
    { action: 'readTable', table: 'Т', columns: ['Цена'], minRows: 150, maxRows: 150 },
    { action: 'assertQuery', query: 'ВЫБРАТЬ "а"', expectedCount: 1 },
    { action: 'waitForm', title: 'Док (создание)', timeoutSec: 7 },
  ]);
  assert.ok(SUPPORTED_STEP_PHRASES.length > 20);
});

test('testclient: command interface and spreadsheet phrases', async () => {
  const res = await executeTool('tc_run_feature', { featurePath: 'examples/testclient/reports.feature', dryRun: true });
  assert.ok(res.ok, JSON.stringify(res.error));
  const steps = (res.data as { plan: { scenarios: { steps: Record<string, unknown>[] }[] } }).plan.scenarios.flatMap((s) => s.steps);
  assert.deepEqual(
    steps.filter((s) => s.action === 'selectCommand').map(({ text: _t, line: _l, ...rest }) => rest),
    [
      { action: 'selectCommand', section: 'Закупки', command: 'Остатки товаров' },
      { action: 'selectCommand', section: 'Закупки', command: 'Поступление товаров' },
    ],
  );
  const sheets = steps.filter((s) => s.action === 'assertSpreadsheet');
  assert.deepEqual(sheets[0].rows, [['Остатки товаров', ''], ['Товар', 'Остаток'], ['Монитор', '1 234,50'], ['Сформировано *', '']]);
  assert.equal(sheets[0].wildcard, true);
  assert.deepEqual([sheets[1].cell, sheets[1].expected], ['R4C3', '1 234,50']);
  assert.deepEqual([sheets[2].field, sheets[2].contains], ['SpreadsheetDocument', ['Поступление товаров']]);

  assert.match(JSON.stringify(plan('Сценарий: С\n\tИ табличный документ "Р" равен:')), /needs a table/);
  assert.match(JSON.stringify(normalizePlan({ steps: [{ action: 'assertSpreadsheet' }] })), /requires one of rows, contains, cell/);
});

test('testclient: JSON plan is validated before 1C is launched', async () => {
  const typo = await executeTool('tc_run_scenario', { steps: [{ action: 'clik', button: 'OK' }] });
  assert.equal(typo.error?.code, 'INVALID_INPUT');
  assert.match(typo.error?.message ?? '', /step 1: unknown action "clik"/);
  assert.match(JSON.stringify(normalizePlan({ steps: [{ action: 'fill', field: 'А' }] })), /requires value/);
  assert.equal(normalizePlan({}).ok, false);
  assert.equal(normalizePlan({ steps: [] }).ok, false);

  const row = normalizePlan({ steps: [{ action: 'fillRow', table: 'Т', values: { Б: 'x', А: 2 }, select: ['Б'] }] });
  assert.ok(row.ok);
  assert.deepEqual(row.value.scenarios[0].steps[0].cells, [
    { column: 'Б', value: 'x', select: true },
    { column: 'А', value: 2, select: false },
  ]);
});

test('testclient: a busy port is refused and foreign processes are never stopped', async () => {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as { port: number }).port;
  try {
    assert.equal(await isPortFree(port), false);
    const started = await startTestClient({ ibConnection: '/F/nonexistent', port });
    assert.equal(!started.ok && started.error.code, 'INVALID_INPUT');
    const stopped = await executeTool('tc_stop', { port });
    assert.equal(stopped.error?.code, 'NOT_FOUND');
  } finally {
    server.close();
  }
});

test('testclient: a port taken on IPv4 only is busy', async () => {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, '0.0.0.0', r));
  try {
    assert.equal(await isPortFree((server.address() as { port: number }).port), false);
  } finally {
    server.close();
  }
});

test('testclient: an interrupted scenario is counted as failed', () => {
  const summary = summarizeReport({
    ok: false,
    connected: true,
    completed: false,
    scenarios: [{ name: 'A', steps: [{ index: 1, action: 'pause', status: 'passed' }] }],
  });
  assert.equal(summary.scenariosPassed, 0);
  assert.equal(summary.scenariosFailed, 1);
});

test('testclient: TestManager sources are bundled and valid', async () => {
  const res = await executeTool('epf_validate', { xmlPath: `${resolveTestManagerSourceDir()}/TestManager.xml` });
  assert.ok(res.ok, JSON.stringify(res));
  assert.equal((res.data as { valid: boolean }).valid, true, JSON.stringify(res.data));
});
