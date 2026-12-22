import { type Result, err, ok } from '../../domain/index.js';
import { type GherkinStep, type ParsedFeature } from '../vanessa/gherkin.js';

export interface TestStep {
  readonly action: string;
  readonly text?: string;
  readonly line?: number;
  readonly [key: string]: unknown;
}

export interface TestScenario {
  readonly name: string;
  readonly steps: readonly TestStep[];
}

export interface TestPlan {
  readonly connectTimeoutSec?: number;
  readonly scenarios: readonly TestScenario[];
}

/** Actions understood by TestManager.epf, with their required parameters. */
export const TEST_ACTIONS: Readonly<Record<string, { readonly required: readonly string[]; readonly description: string }>> = {
  openLink: { required: ['link'], description: 'Open a navigation link: e1cib/list/Справочник.Имя, e1cib/data/..., e1cib/app/Обработка.Имя' },
  selectCommand: { required: [], description: 'Use the command interface: section="Продажи" and/or command="Заказы" by title' },
  inspectCommands: { required: [], description: 'Return the command interface tree (sections, commands). section opens that section first' },
  waitForm: { required: ['title'], description: 'Wait for a form and make it current. "*" is a wildcard; without it a substring matches. timeoutSec=20' },
  waitFormClosed: { required: ['title'], description: 'Wait until the form with this exact title (or "*" pattern) is gone. timeoutSec=20' },
  inspectForm: { required: [], description: 'Return title, open forms, messages and the usable elements of the current form: visible fields, tables, buttons, pages and collapsed groups. filter="text" searches names and titles of all elements, hidden ones too; full=true returns everything' },
  activate: { required: ['field'], description: 'Activate a field. Optional table' },
  activatePage: { required: ['page'], description: 'Open a form page by element name or title' },
  expandGroup: { required: ['group'], description: 'Expand a collapsed form group by element name or title: fields inside it are invisible until then' },
  fill: { required: ['field', 'value'], description: 'Type text into a field, leave it and check that the form took the value; "" clears the field. Returns the value shown. verify=false only types. Optional table for the current row' },
  select: { required: ['field', 'value'], description: 'Pick an exact value from the drop-down list ("Name (Code)" items match a unique name); byString=true picks the first item containing the text. Optional table' },
  setCheckbox: { required: ['field'], description: 'Set the checkbox to "checked" (default true). Optional table' },
  click: { required: ['button'], description: 'Press a form button by element name or title. Optional table to activate first' },
  dialog: { required: ['button'], description: 'Press a button in the active question/warning window' },
  addRow: { required: ['table'], description: 'Add a table row' },
  fillRow: { required: ['table', 'values'], description: 'Add a row and fill it: values={column: value}, select=[columns picked from drop-down], addRow=true, endEdit=true. Checks every value like fill and returns what the row shows; verify=false skips the check' },
  endEdit: { required: ['table'], description: 'Finish row editing; cancel=true discards changes' },
  gotoRow: { required: ['table', 'row'], description: 'Move to the row matching row={column: value}' },
  chooseRow: { required: ['table'], description: 'Double-click the current row: open the list item or choose the value' },
  readTable: { required: ['table'], description: 'Return rows. columns=[...] (default all), maxRows=100, minRows fails when there are fewer' },
  assertTable: { required: ['table', 'rows'], description: 'Check that rows=[{column: value}] are present; exact=true compares count and order too' },
  assertField: { required: ['field', 'expected'], description: 'Check a displayed value (case-insensitive equality); contains=true for a substring. Optional table' },
  readSpreadsheet: { required: [], description: 'Return cells of a spreadsheet (report, print form) as rows. field defaults to the first one on the active form; maxRows=200' },
  assertSpreadsheet: { required: [], description: 'Check a spreadsheet: rows=[[...]] (whole content, empty rows/columns ignored), contains=[values], or cell="R1C2" + expected. wildcard=true enables "*". field optional, timeoutSec=5' },
  assertQuery: { required: ['query'], description: 'Run a 1C query in the manager infobase session; expectedCount or minCount' },
  getMessages: { required: [], description: 'Return user messages shown in the client' },
  assertMessage: { required: ['message'], description: 'Wait for a user message containing the text. Messages are hidden while a modal error window is open: close it with "dialog" first. timeoutSec=5' },
  closeForm: { required: [], description: 'Close the active window' },
  pause: { required: ['ms'], description: 'Wait' },
};

const Q = '⟦(\\d+)⟧';
const N = '(\\d+)';

function tokenize(text: string): { normalized: string; values: string[] } {
  const values: string[] = [];
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = text.indexOf(ch, i + 1);
      if (end > i) {
        values.push(text.slice(i + 1, end));
        out += `⟦${values.length - 1}⟧`;
        i = end;
        continue;
      }
    }
    out += ch;
  }
  return { normalized: out.replace(/\s+/g, ' ').trim(), values };
}

interface MapState {
  readonly lastField: Map<string, string>;
}

type Table = readonly (readonly string[])[];

function tableToRows(table: Table): Record<string, string>[] {
  const [header, ...rows] = table;
  return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ''])));
}

type Extract = { table?: Table; q: (group: number) => string; n: (group: number) => number | undefined; m: RegExpMatchArray };

interface Rule {
  readonly re: RegExp;
  readonly needsTable: boolean;
  readonly build: (x: Extract, state: MapState) => Record<string, unknown> | string;
}

function rule(pattern: string, build: Rule['build'], needsTable = false): Rule {
  return { needsTable, re: new RegExp(`^${pattern.replace(/\{Q\}/g, Q).replace(/\{N\}/g, N)}$`, 'iu'), build };
}

const TIMEOUT = '(?: в течение {N} секунд[а-я]*)?';
const CHOOSE = 'я выбираю (точное значение|по строке)';

const byString = (mode: string) => (mode.toLowerCase() === 'по строке' ? { byString: true } : {});

const RULES: readonly Rule[] = [
  // Vanessa needs this step to connect; here the runner has already connected the client.
  rule('я открыл новый сеанс TestClient или подключил уже существующий', () => ({ action: 'pause', ms: 0 })),
  rule('(?:я )?открываю навигационную ссылку {Q}', (x) => ({ action: 'openLink', link: x.q(1) })),
  rule('в командном интерфейсе я выбираю {Q} {Q}', (x) => ({ action: 'selectCommand', section: x.q(1), command: x.q(2) })),
  rule('в панели разделов я выбираю {Q}', (x) => ({ action: 'selectCommand', section: x.q(1) })),
  rule('в панели функций я выбираю {Q}', (x) => ({ action: 'selectCommand', command: x.q(1) })),
  rule('табличный документ(?: формы)?(?: с именем)? {Q} (?:стал )?равен(?: (по шаблону))?:?', (x) => ({
    action: 'assertSpreadsheet',
    field: x.q(1),
    rows: x.table,
    ...(x.m[2] ? { wildcard: true } : {}),
  }), true),
  rule('табличный документ(?: формы)?(?: с именем)? {Q} содержит значения(?: (по шаблону))?:?', (x) => ({
    action: 'assertSpreadsheet',
    field: x.q(1),
    contains: x.table?.flat(),
    ...(x.m[2] ? { wildcard: true } : {}),
  }), true),
  rule('табличный документ(?: формы)?(?: с именем)? {Q} в ячейке {Q} имеет текст {Q}', (x) => ({
    action: 'assertSpreadsheet',
    field: x.q(1),
    cell: x.q(2),
    expected: x.q(3),
  })),
  rule('открылось окно {Q}', (x) => ({ action: 'waitForm', title: x.q(1) })),
  rule(`я жду открытия (?:окна|формы) {Q}${TIMEOUT}`, (x) => ({
    action: 'waitForm',
    title: x.q(1),
    ...(x.n(2) !== undefined ? { timeoutSec: x.n(2) } : {}),
  })),
  rule(`я жду закрытия (?:окна|формы) {Q}${TIMEOUT}`, (x) => ({
    action: 'waitFormClosed',
    title: x.q(1),
    ...(x.n(2) !== undefined ? { timeoutSec: x.n(2) } : {}),
  })),
  rule('в таблице {Q} в поле(?: с именем)? {Q} я ввожу текст {Q}', (x, s) => {
    s.lastField.set(x.q(1), x.q(2));
    return { action: 'fill', table: x.q(1), field: x.q(2), value: x.q(3) };
  }),
  rule('в таблице {Q} я активизирую поле(?: с именем)? {Q}', (x, s) => {
    s.lastField.set(x.q(1), x.q(2));
    return { action: 'activate', table: x.q(1), field: x.q(2) };
  }),
  rule('в таблице {Q} я ввожу текст {Q}', (x, s) => {
    const field = s.lastField.get(x.q(1));
    if (!field) return `no active field in table "${x.q(1)}" — add "я активизирую поле с именем ..." first`;
    return { action: 'fill', table: x.q(1), field, value: x.q(2) };
  }),
  rule(`в таблице {Q} из выпадающего списка(?: с именем)? {Q} ${CHOOSE} {Q}`, (x, s) => {
    s.lastField.set(x.q(1), x.q(2));
    return { action: 'select', table: x.q(1), field: x.q(2), value: x.q(4), ...byString(x.m[3]) };
  }),
  rule('в таблице {Q} я нажимаю на кнопку(?: с именем)? {Q}', (x) => ({ action: 'click', table: x.q(1), button: x.q(2) })),
  rule('в таблице {Q} я завершаю редактирование строки', (x) => ({ action: 'endEdit', table: x.q(1) })),
  rule('в таблице {Q} я отменяю редактирование строки', (x) => ({ action: 'endEdit', table: x.q(1), cancel: true })),
  rule('в таблице {Q} количество строк по колонке {Q} не меньше {N}', (x) => ({
    action: 'readTable',
    table: x.q(1),
    columns: [x.q(2)],
    minRows: x.n(3),
    maxRows: Math.max(100, x.n(3) ?? 0),
  })),
  rule('в таблице {Q} я перехожу к строке:?', (x) => {
    const rows = tableToRows(x.table ?? []);
    return rows.length === 1 ? { action: 'gotoRow', table: x.q(1), row: rows[0] } : 'expected a table with a header and exactly one row';
  }, true),
  rule('в таблице {Q} я выбираю текущую строку', (x) => ({ action: 'chooseRow', table: x.q(1) })),
  rule('таблица {Q} (стала равной|содержит строки):?', (x) => {
    const rows = tableToRows(x.table ?? []);
    if (rows.length === 0) return 'expected a table with a header and at least one row';
    return { action: 'assertTable', table: x.q(1), rows, exact: x.m[2].toLowerCase() === 'стала равной' };
  }, true),
  rule('(?:я )?(устанавливаю|снимаю) флаг(?: с именем)? {Q}', (x) => ({
    action: 'setCheckbox',
    field: x.q(2),
    checked: x.m[1].toLowerCase() === 'устанавливаю',
  })),
  rule('(?:я )?перехожу к закладке(?: с именем)? {Q}', (x) => ({ action: 'activatePage', page: x.q(1) })),
  rule('(?:я )?разворачиваю группу(?: с именем)? {Q}', (x) => ({ action: 'expandGroup', group: x.q(1) })),
  rule('(?:я жду, что )?в сообщениях пользователю (?:есть|будет) подстрока {Q}' + TIMEOUT, (x) => ({
    action: 'assertMessage',
    message: x.q(1),
    ...(x.n(2) !== undefined ? { timeoutSec: x.n(2) } : {}),
  })),
  rule('элемент формы(?: с именем)? {Q} содержит текст {Q}', (x) => ({
    action: 'assertField',
    field: x.q(1),
    expected: x.q(2),
    contains: true,
  })),
  rule('в поле(?: с именем)? {Q} я ввожу текст {Q}', (x) => ({ action: 'fill', field: x.q(1), value: x.q(2) })),
  rule(`из выпадающего списка(?: с именем)? {Q} ${CHOOSE} {Q}`, (x) => ({ action: 'select', field: x.q(1), value: x.q(3), ...byString(x.m[2]) })),
  rule('я нажимаю в диалоге на кнопку {Q}', (x) => ({ action: 'dialog', button: x.q(1) })),
  rule('я нажимаю на кнопку(?: с именем)? {Q}', (x) => ({ action: 'click', button: x.q(1) })),
  rule('я активизирую поле(?: с именем)? {Q}', (x) => ({ action: 'activate', field: x.q(1) })),
  rule('элемент формы(?: с именем)? {Q} стал равен {Q}', (x) => ({ action: 'assertField', field: x.q(1), expected: x.q(2) })),
  rule('я закрываю текущее окно', () => ({ action: 'closeForm' })),
  rule('запрос к базе {Q} возвращает (не меньше )?{N} строк[а-я]*', (x) =>
    x.m[2] ? { action: 'assertQuery', query: x.q(1), minCount: x.n(3) } : { action: 'assertQuery', query: x.q(1), expectedCount: x.n(3) },
  ),
  rule('(?:я жду|пауза) {N} (?:секунд[а-я]*|сек)', (x) => ({ action: 'pause', ms: (x.n(1) ?? 1) * 1000 })),
];

export const SUPPORTED_STEP_PHRASES: readonly string[] = [
  'я открыл новый сеанс TestClient или подключил уже существующий (в tc_* ничего не делает: клиент уже подключен)',
  'я открываю навигационную ссылку "e1cib/list/Документ.Имя"',
  'открылось окно "Заголовок" / я жду открытия окна "Заголовок" в течение 20 секунд',
  'я жду закрытия окна "Заголовок" в течение 20 секунд',
  'в поле с именем "Реквизит" я ввожу текст "значение"',
  'из выпадающего списка с именем "Реквизит" я выбираю точное значение "значение" / я выбираю по строке "часть"',
  'я нажимаю на кнопку с именем "ФормаПровестиИЗакрыть"',
  'я активизирую поле с именем "Реквизит"',
  'элемент формы с именем "Реквизит" стал равен "значение"',
  'в таблице "Товары" я нажимаю на кнопку с именем "ТоварыДобавить"',
  'в таблице "Товары" в поле с именем "ТоварыКоличество" я ввожу текст "2"',
  'в таблице "Товары" я активизирую поле с именем "ТоварыЦена" + в таблице "Товары" я ввожу текст "100"',
  'в таблице "Товары" из выпадающего списка с именем "ТоварыНоменклатура" я выбираю точное значение "..."',
  'в таблице "Товары" я завершаю редактирование строки',
  'в таблице "Список" количество строк по колонке "Номер" не меньше 2',
  'я нажимаю в диалоге на кнопку "Да"',
  'я закрываю текущее окно',
  'в командном интерфейсе я выбираю "Раздел" "Команда"',
  'в панели разделов я выбираю "Раздел" / в панели функций я выбираю "Команда"',
  'табличный документ "Результат" равен: / равен по шаблону: (+ таблица без заголовка, "*" — любой текст)',
  'табличный документ "Результат" содержит значения: (+ таблица)',
  'табличный документ "Результат" в ячейке "R1C1" имеет текст "значение"',
  'в таблице "Список" я перехожу к строке: (+ таблица с заголовком и одной строкой)',
  'в таблице "Список" я выбираю текущую строку',
  'таблица "Товары" стала равной: / таблица "Товары" содержит строки: (+ таблица)',
  'я устанавливаю флаг с именем "Услуга" / я снимаю флаг с именем "Услуга"',
  'я перехожу к закладке с именем "Страница"',
  'я жду, что в сообщениях пользователю будет подстрока "текст" в течение 10 секунд',
  'элемент формы с именем "Реквизит" содержит текст "часть"',
  'запрос к базе \'ВЫБРАТЬ ...\' возвращает не меньше 2 строк (расширение, в Vanessa нет)',
  'я жду 2 секунды',
];

export function mapGherkinStep(step: GherkinStep, state: MapState): Result<TestStep> {
  const { normalized, values } = tokenize(step.text);
  for (const r of RULES) {
    const m = normalized.match(r.re);
    if (!m) continue;
    if (step.table && !r.needsTable) {
      return err('INVALID_INPUT', `Line ${step.line}: step "${step.text}" does not take a table`);
    }
    if (r.needsTable && !step.table) {
      return err('INVALID_INPUT', `Line ${step.line}: step "${step.text}" needs a table`);
    }
    const extract: Extract = {
      m,
      table: step.table,
      q: (g) => values[Number(m[g])] ?? '',
      n: (g) => (m[g] !== undefined ? Number(m[g]) : undefined),
    };
    const built = r.build(extract, state);
    if (typeof built === 'string') {
      return err('INVALID_INPUT', `Line ${step.line}: ${built}`);
    }
    return ok({ ...built, text: `${step.keyword} ${step.text}`, line: step.line } as TestStep);
  }
  return err('UNSUPPORTED', `Line ${step.line}: unsupported step "${step.keyword} ${step.text}"`);
}

export function featureToPlan(
  feature: ParsedFeature,
  options: { readonly scenario?: string } = {},
): Result<TestPlan> {
  const selected = options.scenario
    ? feature.scenarios.filter((s) => s.name === options.scenario)
    : feature.scenarios;
  if (selected.length === 0) {
    return err('NOT_FOUND', options.scenario ? `Scenario "${options.scenario}" not found` : 'Feature has no scenarios', {
      details: { available: feature.scenarios.map((s) => s.name) },
    });
  }

  const problems: string[] = (feature.unparsed ?? []).map((l) => `Line ${l.line}: not a Gherkin step: "${l.text}"`);
  const scenarios: TestScenario[] = [];
  for (const scenario of selected) {
    const state: MapState = { lastField: new Map() };
    const steps: TestStep[] = [];
    for (const step of [...(feature.background ?? []), ...scenario.steps]) {
      const mapped = mapGherkinStep(step, state);
      if (mapped.ok) steps.push(mapped.value);
      else problems.push(mapped.error.message);
    }
    if (steps.length === 0 && problems.length === 0) problems.push(`Line ${scenario.line}: scenario "${scenario.name}" has no steps`);
    scenarios.push({ name: scenario.name, steps });
  }

  if (problems.length > 0) {
    return err('UNSUPPORTED', `${problems.length} step(s) cannot be mapped to TestClient actions`, {
      details: { problems, supported: SUPPORTED_STEP_PHRASES },
      remediation: 'Rephrase steps using the supported Vanessa-style phrases or use tc_run_scenario with JSON steps.',
    });
  }

  return ok({ scenarios });
}

function normalizeStep(raw: Record<string, unknown>, where: string): Result<TestStep> {
  const action = raw.action;
  const spec = typeof action === 'string' && Object.hasOwn(TEST_ACTIONS, action) ? TEST_ACTIONS[action] : undefined;
  if (!spec) {
    return err('INVALID_INPUT', `${where}: unknown action ${JSON.stringify(action)}`, {
      details: { actions: Object.keys(TEST_ACTIONS) },
    });
  }
  const missing = spec.required.filter((key) => raw[key] === undefined || raw[key] === null);
  if (missing.length > 0) {
    return err('INVALID_INPUT', `${where}: action "${String(action)}" requires ${missing.join(', ')}`);
  }
  const anyOf = { selectCommand: ['section', 'command'], assertSpreadsheet: ['rows', 'contains', 'cell'] }[String(action)];
  if (anyOf && !anyOf.some((key) => raw[key] !== undefined)) {
    return err('INVALID_INPUT', `${where}: action "${String(action)}" requires one of ${anyOf.join(', ')}`);
  }
  if (action !== 'fillRow') return ok(raw as TestStep);

  const { values, select, ...rest } = raw;
  if (typeof values !== 'object' || Array.isArray(values)) {
    return err('INVALID_INPUT', `${where}: "values" must be an object {column: value}`);
  }
  const selected = new Set(Array.isArray(select) ? select : []);
  // An array keeps the column order: 1C maps are unordered, and handlers may depend on the fill order.
  const cells = Object.entries(values as object).map(([column, value]) => ({ column, value, select: selected.has(column) }));
  return ok({ ...rest, cells } as unknown as TestStep);
}

export function normalizePlan(input: {
  readonly scenarios?: readonly { readonly name?: string; readonly steps: readonly Record<string, unknown>[] }[];
  readonly steps?: readonly Record<string, unknown>[];
}): Result<TestPlan> {
  const raw = input.scenarios ?? (input.steps ? [{ name: 'Scenario', steps: input.steps }] : []);
  if (raw.length === 0 || raw.some((s) => s.steps.length === 0)) {
    return err('INVALID_INPUT', 'Plan must contain non-empty "steps" or "scenarios".');
  }
  const scenarios: TestScenario[] = [];
  for (const [i, scenario] of raw.entries()) {
    const name = scenario.name ?? `Scenario ${i + 1}`;
    const steps: TestStep[] = [];
    for (const [j, step] of scenario.steps.entries()) {
      const res = normalizeStep(step, `${name}, step ${j + 1}`);
      if (!res.ok) return res;
      steps.push(res.value);
    }
    scenarios.push({ name, steps });
  }
  return ok({ scenarios });
}
