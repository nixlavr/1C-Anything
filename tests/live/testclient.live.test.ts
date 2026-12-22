import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { executeTool } from '../../src/contracts/index.js';
import { createInfobase, discover1CBinary, loadXml } from '../../src/providers/platform/index.js';
import { type TestRunOutcome, ensureTestManagerEpf, startTestClient, stopTestClient } from '../../src/providers/testclient/index.js';
import { FIXTURE_USER, FIXTURE_USER2, writeFixtureConfig } from './fixture.js';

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
    cpSync(join(dir, 'ib'), join(dir, 'ib4'), { recursive: true });
  });
  // Windows releases the infobase files a moment after 1C has exited.
  after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));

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
        { name: 'FAIL collapsed group', steps: [{ action: 'fill', field: 'Примечание', value: 'текст' }] },
        {
          name: 'expanded group',
          steps: [
            { action: 'expandGroup', group: 'Дополнительно' },
            { action: 'fill', field: 'Примечание', value: 'текст' },
            { action: 'assertField', field: 'Примечание', expected: 'текст' },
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
    assert.match(errorOf('FAIL collapsed group')?.error ?? '', /Невидимый пользователю элемент/);
    const expanded = report.scenarios.find((x) => x.name === 'expanded group');
    assert.equal(expanded?.status, 'passed', JSON.stringify(expanded));
    assert.match(errorOf('FAIL wrong cell')?.error ?? '', /ожидалось "1 234,5", фактически "1\s234,50"/);
    assert.match(errorOf('FAIL missing value')?.error ?? '', /нет ячейки со значением "Ноутбук"/);
    assert.equal(errorOf('FAIL no wildcard by default')?.status, 'failed');
    assert.match(errorOf('FAIL unknown section')?.error ?? '', /Раздел "Продажи" не найден.*Главное; Закупки/s);
  });

  test('values the form did not take are errors; start parameters; short and full form description', async () => {
    const started = await executeTool('tc_start', {
      ...targetFor('ib4'),
      port: 48321,
      user: FIXTURE_USER2,
      managerUser: FIXTURE_USER,
      params: 'РежимПроверки',
    });
    assert.ok(started.ok, JSON.stringify(started.error));
    const { port } = started.data as { port: number };
    const newGoods = (name: string) => [
      { action: 'openLink', link: 'e1cib/list/Справочник.Номенклатура' },
      { action: 'waitForm', title: 'Номенклатура' },
      { action: 'click', button: 'ФормаСоздать' },
      { action: 'waitForm', title: 'Товар (создание)' },
      { action: 'fill', field: 'Наименование', value: name },
      { action: 'click', button: 'ФормаЗаписатьИЗакрыть' },
      { action: 'waitFormClosed', title: 'Товар (создание)*' },
    ];
    const row = (values: object, extra: object = {}) => ({ action: 'fillRow', table: 'Товары', values, ...extra });
    const one = (name: string, step: object) => ({ name, steps: [step] });
    try {
      const res = await executeTool('tc_run_scenario', {
        port,
        scenarios: [
          { name: 'goods', steps: [...newGoods('Монитор'), ...newGoods('Монета')] },
          {
            name: 'taken',
            steps: [
              { action: 'openLink', link: 'e1cib/list/Документ.ПоступлениеТоваров' },
              { action: 'waitForm', title: 'Поступление товаров' },
              { action: 'click', button: 'ФормаСоздать' },
              { action: 'waitForm', title: 'Поступление товаров (создание)' },
              { action: 'fill', field: 'Аналог', value: 'Монитор' },
              { action: 'fill', field: 'Аналог', value: 'Моне' },
              { action: 'fill', field: 'Срок', value: '05.03.2026' },
              { action: 'fill', field: 'Комментарий', value: 'текст' },
              { action: 'fill', field: 'Комментарий', value: '' },
              row({ Номенклатура: 'Монитор', Количество: 2, Цена: '1000.5', Сумма: 0 }),
              // The reference is the last value typed: ending the row at once used to lose it.
              row({ Количество: 3, Номенклатура: 'Монета' }),
            ],
          },
          one('FAIL reference', { action: 'fill', field: 'Аналог', value: 'Нет такого' }),
          one('FAIL ambiguous', { action: 'fill', field: 'Аналог', value: 'Мон' }),
          one('FAIL date', { action: 'fill', field: 'Срок', value: 'ерунда' }),
          one('FAIL length', { action: 'fill', field: 'Комментарий', value: 'я'.repeat(201) }),
          one('FAIL cell reference', row({ Номенклатура: 'Нет такого', Количество: 1 })),
          { name: 'cancel row', steps: [{ action: 'endEdit', table: 'Товары', cancel: true }] },
          one('FAIL cell number', row({ Количество: '2,7' })),
          {
            name: 'the form still works',
            steps: [
              { action: 'fill', field: 'Комментарий', value: 'после отказа' },
              { action: 'fill', field: 'Аналог', value: '' },
              { action: 'fill', field: 'Срок', value: '' },
              { action: 'readTable', table: 'Товары' },
              { action: 'inspectForm' },
              { action: 'inspectForm', full: true },
            ],
          },
          {
            name: 'start parameters',
            steps: [
              { action: 'openLink', link: 'e1cib/app/Обработка.ОстаткиТоваров' },
              { action: 'waitForm', title: 'Остатки товаров' },
              { action: 'inspectForm' },
              { action: 'inspectForm', filter: 'примечание' },
              { action: 'expandGroup', group: 'Дополнительно' },
              { action: 'assertField', field: 'Примечание', expected: `РежимПроверки / ${FIXTURE_USER2}` },
            ],
          },
        ],
      });
      const { report } = (res.ok ? res.data : res.error?.details) as unknown as TestRunOutcome;
      if (process.env.SHOW) console.log(JSON.stringify(report.scenarios, null, 1));
      const find = (name: string) => report.scenarios.find((x) => x.name === name);
      for (const scenario of report.scenarios) {
        const failed = scenario.steps.find((x) => x.status === 'failed');
        assert.equal(scenario.status, scenario.name.startsWith('FAIL') ? 'failed' : 'passed', `${scenario.name}: ${JSON.stringify(failed)}`);
      }
      const taken = find('taken')?.steps.slice(4).map((x) => x.data);
      assert.deepEqual(taken?.slice(0, 5), ['Монитор', 'Монета', '05.03.2026', 'текст', '']);
      assert.equal((taken?.[5] as Record<string, string>).Номенклатура, 'Монитор');
      assert.equal((taken?.[6] as Record<string, string>).Номенклатура, 'Монета');
      const errorOf = (name: string) => find(name)?.steps[0].error ?? '';
      assert.match(errorOf('FAIL reference'), /Аналог не приняло значение "Нет такого": нет такого значения/);
      assert.match(errorOf('FAIL ambiguous'), /подходит несколько/);
      assert.match(errorOf('FAIL date'), /прежнее значение "05\.03\.2026"/);
      assert.match(errorOf('FAIL length'), /обрезан/);
      assert.match(errorOf('FAIL cell reference'), /ТоварыНоменклатура не приняло значение "Нет такого"/);
      assert.match(errorOf('FAIL cell number'), /другое число - 3/);

      type Form = { elements: { name: string; kind: string; collapsed?: boolean; visible?: boolean }[]; omitted?: number };
      const [table, short, full] = (find('the form still works')?.steps.slice(3) ?? []).map((x) => x.data) as [Record<string, string>[], Form, Form];
      assert.deepEqual(table.slice(0, 2).map((x) => [x.Номенклатура, x.Количество]), [['Монитор', '2'], ['Монета', '3']]);
      assert.ok(short.elements.some((e) => e.name === 'ТоварыДобавить'));
      assert.equal(short.elements.length + (short.omitted ?? 0), full.elements.length);
      assert.ok(short.elements.length < full.elements.length / 2, `${short.elements.length} of ${full.elements.length}`);
      const [reportForm, filtered] = (find('start parameters')?.steps.slice(2) ?? []).map((x) => x.data) as Form[];
      assert.equal(reportForm.elements.find((e) => e.name === 'Дополнительно')?.collapsed, true, JSON.stringify(reportForm));
      assert.deepEqual(filtered.elements.map((e) => [e.name, e.visible]), [['Примечание', false]]);
    } finally {
      const stopped = await executeTool('tc_stop', { port });
      assert.ok(stopped.ok, JSON.stringify(stopped.error));
    }
  });

  test('attached client: inspect, form actions, and failures that must be reported', async () => {
    const target = targetFor('ib2');
    const started = await executeTool('tc_start', { ...target, port: 48311 });
    assert.ok(started.ok, JSON.stringify(started.error));
    const { port, ready, manager } = started.data as { port: number; ready: boolean; manager: { pid: number } };
    assert.equal(ready, true);
    const managerPid = async () =>
      ((await executeTool('tc_status', {})).data as { managers: { port: number; pid: number }[] }).managers.find((m) => m.port === port)?.pid;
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

      // The example agents copy from the skill runs as written. It goes first: leftover forms have the same title.
      const skill = readFileSync('skills/1c-testclient/SKILL.md', 'utf8');
      const example = JSON.parse(/```json\s([\s\S]*?)```/.exec(skill)?.[1] ?? '') as { port: number; steps: object[] };
      const goods = await executeTool('tc_run_scenario', {
        port,
        steps: [
          { action: 'openLink', link: list },
          { action: 'waitForm', title: 'Номенклатура' },
          { action: 'click', button: 'ФормаСоздать' },
          { action: 'waitForm', title: 'Товар (создание)' },
          { action: 'fill', field: 'Наименование', value: 'Монитор' },
          { action: 'click', button: 'ФормаЗаписатьИЗакрыть' },
          { action: 'waitFormClosed', title: 'Товар (создание)*' },
        ],
      });
      assert.ok(goods.ok, JSON.stringify(goods.error));
      const quickStart = await executeTool('tc_run_scenario', { ...example, port });
      assert.ok(quickStart.ok, JSON.stringify(quickStart.error));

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

      // The manager from tc_start served everything above and takes commands without the infobase.
      assert.equal(await managerPid(), manager.pid);
      const before = Date.now();
      const quick = await executeTool('tc_run_scenario', { port, steps: [{ action: 'getMessages' }] });
      assert.ok(quick.ok, JSON.stringify(quick.error));
      assert.ok(Date.now() - before < 3000, `took ${Date.now() - before}ms`);

      // Closed by hand: the next call starts another one for the same client.
      process.kill(manager.pid);
      for (let i = 0; i < 100 && (await managerPid()) !== undefined; i++) await new Promise((r) => setTimeout(r, 50));
      const revived = await executeTool('tc_run_scenario', { ...target, port, steps: [{ action: 'getMessages' }] });
      assert.ok(revived.ok, JSON.stringify(revived.error));
      assert.notEqual(await managerPid(), manager.pid);
    } finally {
      const stopped = await executeTool('tc_stop', { port });
      assert.ok(stopped.ok, JSON.stringify(stopped.error));
      assert.equal(await managerPid(), undefined);
    }
    const again = await executeTool('tc_stop', { port });
    assert.equal(again.error?.code, 'NOT_FOUND');
  });
});
