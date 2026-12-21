import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  getDiagnosticByCode,
  listStandardsSources,
  searchStandards,
} from '../src/providers/standards/index.js';
import {
  findScenarioLine,
  generateFeature,
  parseGherkinText,
} from '../src/providers/vanessa/gherkin.js';

test('standards: loads v8std index and searches ACC & BSLLS diagnostics', () => {
  const sources = listStandardsSources();
  assert.equal(sources.ok, true);
  if (!sources.ok) return;
  assert.ok(sources.value.acc.count > 100);
  assert.ok(sources.value.families.some((f) => f.family === 'bslls' && f.count > 50));

  const hit = searchStandards('СОЕДИНЕНИЕ', { limit: 5 });
  assert.equal(hit.ok, true);
  if (hit.ok) assert.ok(hit.value.hits.length > 0);

  const byCode = getDiagnosticByCode('3');
  assert.equal(byCode.ok, true);
  if (byCode.ok) assert.equal(byCode.value.code, '3');

  const bslls = getDiagnosticByCode('AllFunctionPathMustHaveReturn');
  assert.equal(bslls.ok, true);
  if (bslls.ok) assert.equal(bslls.value.family, 'bslls');
});

test('gherkin: generates, parses, and locates scenario lines in Russian', () => {
  const content = generateFeature({
    language: 'ru',
    name: 'Создание заказа',
    tags: ['@smoke'],
    background: ['Дано я открываю сеанс TestClient'],
    scenarios: [
      {
        name: 'Проверка заполнения формы',
        tags: ['@ui'],
        steps: [
          'Когда я открываю форму "Документ.ЗаказКлиента"',
          'И я заполняю поле "Клиент" значением "Альфа"',
          'Тогда поле "Клиент" равно "Альфа"',
        ],
      },
    ],
  });

  const parsed = parseGherkinText(content);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.language, 'ru');
  assert.equal(parsed.value.name, 'Создание заказа');
  assert.deepEqual(parsed.value.tags, ['@smoke']);
  assert.equal(parsed.value.background?.length, 1);
  assert.equal(parsed.value.scenarios.length, 1);
  assert.equal(parsed.value.scenarios[0].steps.length, 3);

  const dir = mkdtempSync(join(tmpdir(), '1ca-gherkin-'));
  try {
    const file = join(dir, 'order.feature');
    writeFileSync(file, content, 'utf8');
    const lineRes = findScenarioLine(file, 'Проверка заполнения формы');
    assert.equal(lineRes.ok, true);
    if (lineRes.ok) assert.equal(lineRes.value, parsed.value.scenarios[0].line);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
