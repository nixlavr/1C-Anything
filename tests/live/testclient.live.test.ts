import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { executeTool } from '../../src/contracts/index.js';
import { createInfobase, discover1CBinary, loadXml } from '../../src/providers/platform/index.js';
import { type TestRunOutcome, ensureTestManagerEpf, startTestClient, stopTestClient } from '../../src/providers/testclient/index.js';
import { FIXTURE_USER, writeFixtureConfig } from './fixture.js';

// Needs an installed and licensed 1C platform and a display (DISPLAY=:N of an Xvfb server is enough).
const skip = discover1CBinary('thinClient') ? false : '1C platform is not installed';

describe('live TestManager → TestClient', { skip, concurrency: true }, () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-live-'));
  const ibConnection = `/F${join(dir, 'ib')}`;
  const targetFor = (ib: string) => ({ ibConnection: `/F${join(dir, ib)}`, user: FIXTURE_USER, timeoutMs: 60_000 });

  before(async () => {
    writeFixtureConfig(join(dir, 'cfg'));
    const created = await createInfobase({ path: join(dir, 'ib') });
    assert.ok(created.ok && created.value.exitCode === 0, JSON.stringify(created));
    const loaded = await loadXml({ ibConnection, inputDir: join(dir, 'cfg'), updateDb: true });
    assert.ok(loaded.ok && loaded.value.exitCode === 0, JSON.stringify(loaded));
    // The first session creates the test user (see the fixture), so build the EPF before that.
    const epf = await ensureTestManagerEpf({ ibConnection });
    assert.ok(epf.ok, JSON.stringify(epf));
    const first = await startTestClient({ ibConnection });
    assert.ok(first.ok, JSON.stringify(first));
    await new Promise((r) => setTimeout(r, 2000));
    await stopTestClient(first.value.port);
    // A developer license limits clients per infobase, so each parallel test gets its own copy.
    cpSync(join(dir, 'ib'), join(dir, 'ib2'), { recursive: true });
    cpSync(join(dir, 'ib'), join(dir, 'ib3'), { recursive: true });
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  test('example feature passes with a dedicated client', async () => {
    const res = await executeTool('tc_run_feature', { ...targetFor('ib'), featurePath: 'examples/testclient/goods-receipt.feature' });
    assert.ok(res.ok, JSON.stringify(res.error, null, 1));
    const { summary, client } = res.data as TestRunOutcome;
    assert.equal(summary.scenariosPassed, 3);
    assert.equal(client.stopped, true);
  });

  test('command interface, report and print form spreadsheets', async () => {
    const target = targetFor('ib3');
    const feature = await executeTool('tc_run_feature', { ...target, featurePath: 'examples/testclient/reports.feature' });
    assert.ok(feature.ok, JSON.stringify(feature.error, null, 1));
    assert.equal((feature.data as TestRunOutcome).summary.scenariosPassed, 2);

    const res = await executeTool('tc_run_scenario', {
      ...target,
      scenarios: [
        {
          name: 'command tree and raw cells',
          steps: [
            { action: 'inspectCommands', section: 'Закупки' },
            { action: 'selectCommand', command: 'Остатки товаров' },
            { action: 'waitForm', title: 'Остатки товаров' },
            { action: 'click', button: 'Сформировать' },
            { action: 'readSpreadsheet', field: 'Результат' },
          ],
        },
        { name: 'FAIL wrong cell', steps: [{ action: 'assertSpreadsheet', field: 'Результат', cell: 'R4C3', expected: '1 234,5', timeoutSec: 1 }] },
        { name: 'FAIL missing value', steps: [{ action: 'assertSpreadsheet', contains: ['Ноутбук'], timeoutSec: 1 }] },
        { name: 'FAIL no wildcard by default', steps: [{ action: 'assertSpreadsheet', contains: ['Сформировано *'], timeoutSec: 1 }] },
        { name: 'FAIL unknown section', steps: [{ action: 'selectCommand', section: 'Продажи' }] },
      ],
    });
    assert.equal(res.ok, false);
    const { report } = res.error?.details as unknown as TestRunOutcome;
    const steps = report.scenarios[0].steps;
    assert.equal(report.scenarios[0].status, 'passed', JSON.stringify(steps.find((s) => s.status === 'failed')));
    assert.match(JSON.stringify(steps[0].data), /"Остатки товаров"/);
    // Raw cell text keeps the no-break space 1C uses as a thousands separator.
    assert.deepEqual((steps[4].data as string[][])[3], ['Монитор', '', '1\u00a0234,50']);
    const errorOf = (name: string) => report.scenarios.find((x) => x.name === name)?.steps[0];
    assert.match(errorOf('FAIL wrong cell')?.error ?? '', /ожидалось "1 234,5", фактически "1\s234,50"/);
    assert.match(errorOf('FAIL missing value')?.error ?? '', /нет ячейки со значением "Ноутбук"/);
    assert.equal(errorOf('FAIL no wildcard by default')?.status, 'failed');
    assert.match(errorOf('FAIL unknown section')?.error ?? '', /Раздел "Продажи" не найден.*Главное; Закупки/s);
  });

  test('attached client: inspect, form actions, and failures that must be reported', async () => {
    const target = targetFor('ib2');
    const started = await executeTool('tc_start', { ...target, port: 48311 });
    assert.ok(started.ok, JSON.stringify(started.error));
    const { port } = started.data as { port: number };
    const list = 'e1cib/list/Справочник.Номенклатура';
    const newDoc = [
      { action: 'openLink', link: 'e1cib/list/Документ.ПоступлениеТоваров' },
      { action: 'waitForm', title: 'Поступление товаров' },
      { action: 'click', button: 'ФормаСоздать' },
      { action: 'waitForm', title: 'Поступление товаров (создание)' },
    ];
    try {
      const inspected = await executeTool('tc_inspect', { ...target, port, link: list, title: 'Номенклатура' });
      assert.ok(inspected.ok, JSON.stringify(inspected.error));
      const form = inspected.data as { title: string; elements: { kind: string; name: string }[] };
      assert.equal(form.title, 'Номенклатура');
      assert.ok(form.elements.some((e) => e.kind === 'button' && e.name === 'ФормаСоздать'), JSON.stringify(form));
      assert.ok(form.elements.some((e) => e.kind === 'table' && e.name === 'Список'));

      const res = await executeTool('tc_run_scenario', {
        ...target,
        port,
        startClient: false,
        scenarios: [
          {
            name: 'checkbox, row search, equality',
            steps: [
              { action: 'openLink', link: list },
              { action: 'waitForm', title: 'Номенклатура' },
              { action: 'click', button: 'ФормаСоздать' },
              { action: 'waitForm', title: 'Товар (создание)' },
              { action: 'fill', field: 'Наименование', value: 'Доставка 10' },
              { action: 'setCheckbox', field: 'Услуга' },
              { action: 'setCheckbox', field: 'Услуга' },
              { action: 'click', button: 'ФормаЗаписатьИЗакрыть' },
              { action: 'waitFormClosed', title: 'Товар (создание)' },
              { action: 'waitForm', title: 'Номенклатура' },
              { action: 'gotoRow', table: 'Список', row: { Наименование: 'Доставка 10' } },
              { action: 'chooseRow', table: 'Список' },
              { action: 'waitForm', title: 'Доставка 10 (*)' },
              { action: 'assertField', field: 'Наименование', expected: 'Доставка 10' },
              { action: 'assertField', field: 'Услуга', expected: 'Да' },
              { action: 'closeForm' },
              { action: 'assertQuery', query: 'ВЫБРАТЬ 1 ИЗ Справочник.Номенклатура КАК Н ГДЕ Н.Услуга', expectedCount: 1 },
            ],
          },
          {
            name: 'posting is refused with a message; equal rows are all read',
            steps: [
              ...newDoc,
              { action: 'fillRow', table: 'Товары', values: { Номенклатура: 'Доставка 10' }, select: ['Номенклатура'] },
              { action: 'fillRow', table: 'Товары', values: { Номенклатура: 'Доставка 10' }, select: ['Номенклатура'] },
              { action: 'gotoRow', table: 'Товары', row: { Номенклатура: 'Доставка 10' } },
              { action: 'assertField', table: 'Товары', field: 'Номенклатура', expected: 'Доставка 10' },
              { action: 'readTable', table: 'Товары', columns: ['Номенклатура'], minRows: 2 },
              { action: 'click', button: 'ФормаПровести' },
              { action: 'pause', ms: 1000 },
              { action: 'dialog', button: 'OK' },
              { action: 'assertMessage', message: 'Не указано количество в строке 2' },
            ],
          },
          { name: 'FAIL substring is not equality', steps: [...newDoc, { action: 'fill', field: 'Комментарий', value: '10' }, { action: 'assertField', field: 'Комментарий', expected: '1' }] },
          { name: 'FAIL modal error is reported', steps: [...newDoc, { action: 'addRow', table: 'Товары' }, { action: 'endEdit', table: 'Товары' }, { action: 'click', button: 'ФормаПровести' }, { action: 'waitForm', title: 'Нет такого окна', timeoutSec: 2 }] },
          { name: 'FAIL no such window', steps: [{ action: 'dialog', button: 'OK' }, { action: 'waitForm', title: 'Нет такого окна', timeoutSec: 1 }, { action: 'pause', ms: 1 }] },
          { name: 'FAIL no such value', steps: [...newDoc, { action: 'fillRow', table: 'Товары', values: { Номенклатура: 'Нет такого' }, select: ['Номенклатура'] }] },
        ],
      });
      assert.equal(res.ok, false);
      const { report, client } = res.error?.details as unknown as TestRunOutcome;
      for (const scenario of report.scenarios) {
        const expected = scenario.name.startsWith('FAIL') ? 'failed' : 'passed';
        const failed = scenario.steps.find((s) => s.status === 'failed');
        assert.equal(scenario.status, expected, `${scenario.name}: ${JSON.stringify(failed)}`);
      }
      const lastFailure = (name: string) =>
        report.scenarios.find((x) => x.name === name)?.steps.find((x) => x.status === 'failed');
      assert.equal(report.scenarios.length, 6);
      assert.match(lastFailure('FAIL substring is not equality')?.error ?? '', /ожидалось "1", фактически "10"/);
      assert.match(lastFailure('FAIL no such value')?.error ?? '', /нет такого значения/);
      assert.match(lastFailure('FAIL modal error is reported')?.dialog ?? '', /Не удалось провести/);
      const noWindow = report.scenarios.find((x) => x.name === 'FAIL no such window');
      assert.deepEqual(noWindow?.steps.map((x) => x.status), ['passed', 'failed', 'skipped']);
      assert.equal(client.stopped, false, 'an attached client must stay alive');
    } finally {
      const stopped = await executeTool('tc_stop', { port });
      assert.ok(stopped.ok, JSON.stringify(stopped.error));
    }
    const again = await executeTool('tc_stop', { port });
    assert.equal(again.error?.code, 'NOT_FOUND');
  });
});
