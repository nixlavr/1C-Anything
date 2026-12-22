// Real screenshots of 1C for the website: a demo infobase (the live-test fixture) driven by our own
// TestManager → TestClient, captured from the X display.
//
//   Xvfb :77 -screen 0 1440x900x24 &
//   DISPLAY=:77 node --import tsx scripts/website-screens.ts
//
// Needs the 1C platform (thin client and Designer) and ImageMagick (`import`, `magick`).
// Writes website/assets/screens/*.webp.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeTool } from '../src/contracts/index.js';
import { createInfobase, loadXml } from '../src/providers/platform/index.js';
import { ensureTestManagerEpf, startTestClient, stopTestClient } from '../src/providers/testclient/index.js';
import { FIXTURE_USER, writeFixtureConfig } from '../tests/live/fixture.js';

const display = process.env.DISPLAY;
if (!display) throw new Error('Set DISPLAY to an X server (for example Xvfb :77).');
const out = join(import.meta.dirname, '..', 'website', 'assets', 'screens');
mkdirSync(out, { recursive: true });

const dir = mkdtempSync(join(tmpdir(), '1ca-screens-'));
const ibConnection = `/F${join(dir, 'ib')}`;
const target = { ibConnection, user: FIXTURE_USER, timeoutMs: 120_000 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function must<T extends { ok: boolean }>(label: string, res: T): T {
  if (!res.ok) throw new Error(`${label}: ${JSON.stringify(res, null, 1)}`);
  return res;
}

function shot(name: string): void {
  const raw = join(dir, `${name}.png`);
  execFileSync('import', ['-display', display!, '-window', 'root', raw]);
  // Trim the empty desktop around the window, keep it sharp and small.
  execFileSync('magick', [raw, '-trim', '+repage', '-quality', '88', join(out, `${name}.webp`)]);
  console.log(`  ${name}.webp`);
}

const steps = (list: readonly Record<string, unknown>[]) => list;

try {
  writeFixtureConfig(join(dir, 'cfg'));
  must('create', await createInfobase({ path: join(dir, 'ib') }));
  must('load', await loadXml({ ibConnection, inputDir: join(dir, 'cfg'), updateDb: true }));
  must('epf', await ensureTestManagerEpf({ ibConnection }));
  // The first session creates the test user of the fixture.
  const first = must('first start', await startTestClient({ ibConnection }));
  await sleep(2000);
  await stopTestClient(first.value.port);

  const started = must('tc_start', await executeTool('tc_start', { ...target, port: 48511 }));
  const { port } = started.data as { port: number };
  const run = async (label: string, list: readonly Record<string, unknown>[]) =>
    must(label, await executeTool('tc_run_scenario', { ...target, port, startClient: false, steps: list }));
  try {
    for (const name of ['Ноутбук Pro 14', 'Монитор 27 4K']) {
      await run(`item ${name}`, [
        { action: 'openLink', link: 'e1cib/list/Справочник.Номенклатура' },
        { action: 'waitForm', title: 'Номенклатура' },
        { action: 'click', button: 'ФормаСоздать' },
        { action: 'waitForm', title: 'Товар (создание)' },
        { action: 'fill', field: 'Наименование', value: name },
        { action: 'click', button: 'ФормаЗаписатьИЗакрыть' },
        { action: 'waitFormClosed', title: 'Товар (создание)' },
      ]);
    }
    await run(
      'document',
      steps([
        { action: 'openLink', link: 'e1cib/list/Документ.ПоступлениеТоваров' },
        { action: 'waitForm', title: 'Поступление товаров' },
        { action: 'click', button: 'ФормаСоздать' },
        { action: 'waitForm', title: 'Поступление товаров (создание)' },
        { action: 'fill', field: 'Комментарий', value: 'Поставка от ТОО «Арна Логистик»' },
        { action: 'fillRow', table: 'Товары', values: { Номенклатура: 'Ноутбук Pro 14', Количество: 4, Цена: 120000, Сумма: 480000 }, select: ['Номенклатура'] },
        { action: 'fillRow', table: 'Товары', values: { Номенклатура: 'Монитор 27 4K', Количество: 2, Цена: 40000, Сумма: 80000 }, select: ['Номенклатура'] },
      ]),
    );
    await sleep(1500);
    shot('testclient-document');

    await run('post', [
      { action: 'click', button: 'ФормаПровестиИЗакрыть' },
      { action: 'waitFormClosed', title: 'Поступление товаров (создание)' },
      { action: 'waitForm', title: 'Поступление товаров' },
    ]);
    await sleep(1500);
    shot('testclient-journal');

    await run('report', [
      { action: 'selectCommand', section: 'Закупки', command: 'Остатки товаров' },
      { action: 'waitForm', title: 'Остатки товаров' },
      { action: 'click', button: 'Сформировать' },
      { action: 'assertSpreadsheet', field: 'Результат', contains: ['Монитор'] },
    ]);
    await sleep(1500);
    shot('testclient-report');
  } finally {
    await executeTool('tc_stop', { port });
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
