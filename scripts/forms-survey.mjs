// Survey of the managed forms in a 1C configuration XML dump: which form properties, layouts, element
// properties, names, style items, module areas and БСП/УНФ calls the forms use. The numbers in
// skills/1c-forms/TYPICAL-STYLE.md come from it (УНФ 3.0.9.3 for Kazakhstan).
//
// usage: node scripts/forms-survey.mjs <dump/src/cf> <out.json>
//
// Forms are split by origin through subsystem membership: "unf" (application sections of УНФ), "library"
// (БСП, ЭДО, ГосИС, ЗУП, regulated reporting...), "mixed" (library objects placed in application sections,
// treated as library), "other"/"none". Adjust LIBRARY_ROOTS / APP_ROOTS for another configuration.
import { readFileSync, readdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { XMLParser } = require('fast-xml-parser');

const root = process.argv[2];
const outFile = process.argv[3];
if (!root || !outFile) {
  console.error('usage: node scripts/forms-survey.mjs <dump/src/cf> <out.json>');
  process.exit(2);
}

const LIBRARY_ROOTS = new Set([
  'СтандартныеПодсистемы', 'ЭлектронноеВзаимодействие', 'ИнтернетПоддержкаПользователей', 'ГосИС', 'ИнтеграцияГОСИС',
  'МаркировкаИСМПТК', 'МаркировкаИСЦЭДМ', 'ЗарплатаКадрыПодсистемы', 'РегламентированнаяОтчетность', 'ТехнологияСервиса',
  'ИнтеграцияС1СДокументооборотом', 'РаспознаваниеДокументовПодсистемы', 'ПоддержкаОборудования', 'УправлениеМобильнымиПриложениями',
]);
const APP_ROOTS = new Set(['CRM', 'Деньги', 'Закупки', 'Компания', 'Налоги', 'Настройки', 'НормативноСправочнаяИнформация', 'Персонал',
  'Продажи', 'Производство', 'Работы', 'Склад', 'РМК', 'СлужебныеПодсистемы', 'МобильноеПриложениеУНФ', 'РаспознаваниеДокументов']);
export const overlap = [];

// --- subsystem membership -------------------------------------------------------------------
const membership = new Map(); // "Document.X" -> Set(root subsystem)
function walkSubsystems(dir, rootName) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.xml')) continue;
    const name = f.slice(0, -4);
    const r = rootName ?? name;
    const text = readFileSync(join(dir, f), 'utf8');
    for (const m of text.matchAll(/<xr:Item xsi:type="xr:MDObjectRef">([^<]+)<\/xr:Item>/g)) {
      if (!membership.has(m[1])) membership.set(m[1], new Set());
      membership.get(m[1]).add(r);
    }
    walkSubsystems(join(dir, name, 'Subsystems'), r);
  }
}
walkSubsystems(join(root, 'Subsystems'), null);

function origin(ref) {
  const s = membership.get(ref);
  if (!s) return 'none';
  const roots = [...s];
  const lib = roots.some((r) => LIBRARY_ROOTS.has(r));
  const app = roots.some((r) => APP_ROOTS.has(r));
  if (lib && app) { overlap.push(ref + ' ' + roots.join(',')); return 'mixed'; }
  if (lib) return 'library';
  if (app) return 'unf';
  return 'other';
}

// --- form list ---------------------------------------------------------------------------------
const TYPE_DIRS = {
  Documents: 'Document', Catalogs: 'Catalog', DataProcessors: 'DataProcessor', Reports: 'Report',
  InformationRegisters: 'InformationRegister', AccumulationRegisters: 'AccumulationRegister',
  ChartsOfCharacteristicTypes: 'ChartOfCharacteristicTypes', ChartsOfAccounts: 'ChartOfAccounts',
  ChartsOfCalculationTypes: 'ChartOfCalculationTypes', BusinessProcesses: 'BusinessProcess', Tasks: 'Task',
  ExchangePlans: 'ExchangePlan', DocumentJournals: 'DocumentJournal', Enums: 'Enum', AccountingRegisters: 'AccountingRegister',
  FilterCriteria: 'FilterCriterion', SettingsStorages: 'SettingsStorage',
};
const forms = [];
for (const [dirName, typeName] of Object.entries(TYPE_DIRS)) {
  const dir = join(root, dirName);
  if (!existsSync(dir)) continue;
  for (const obj of readdirSync(dir)) {
    const formsDir = join(dir, obj, 'Forms');
    if (!existsSync(formsDir) || !statSync(join(dir, obj)).isDirectory()) continue;
    const meta = existsSync(join(dir, obj + '.xml')) ? readFileSync(join(dir, obj + '.xml'), 'utf8') : '';
    const defaults = {};
    for (const m of meta.matchAll(/<(Default\w*Form)>[^<]*\.Form\.([^<]+)<\/\1>/g)) defaults[m[2]] = m[1];
    for (const f of readdirSync(formsDir)) {
      const p = join(formsDir, f, 'Ext', 'Form.xml');
      if (existsSync(p)) forms.push({ owner: `${typeName}.${obj}`, ownerType: typeName, form: f, path: p, role: defaults[f] ?? null });
    }
  }
}
const common = join(root, 'CommonForms');
if (existsSync(common)) {
  for (const f of readdirSync(common)) {
    const p = join(common, f, 'Ext', 'Form.xml');
    if (existsSync(p)) forms.push({ owner: `CommonForm.${f}`, ownerType: 'CommonForm', form: f, path: p, role: null });
  }
}

// --- parsing -----------------------------------------------------------------------------------
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', parseTagValue: false, trimValues: true });
function node(raw) {
  const tag = Object.keys(raw).find((k) => k !== ':@');
  return { tag, attrs: raw[':@'] ?? {}, kids: Array.isArray(raw[tag]) ? raw[tag] : [] };
}
function children(n) { return n.kids.filter((k) => !('#text' in k)).map(node); }
function text(n) { const t = n.kids.find((k) => '#text' in k); return t ? String(t['#text']) : null; }
function child(n, tag) { return children(n).find((c) => c.tag === tag); }
function ru(n) {
  if (!n) return null;
  for (const it of children(n)) if (it.tag === 'v8:item') {
    const lang = child(it, 'v8:lang'); const c = child(it, 'v8:content');
    if (lang && text(lang) === 'ru') return c ? text(c) : '';
  }
  return null;
}

const ELEMENTS = new Set(['UsualGroup', 'Pages', 'Page', 'Table', 'InputField', 'LabelField', 'CheckBoxField', 'LabelDecoration',
  'PictureDecoration', 'Button', 'ButtonGroup', 'Popup', 'CommandBar', 'RadioButtonField', 'PictureField', 'ColumnGroup',
  'SpreadSheetDocumentField', 'HTMLDocumentField', 'TextDocumentField', 'CalendarField', 'TrackBarField', 'ProgressBarField',
  'FormattedDocumentField', 'PlannerField', 'ChartField', 'GanttChartField', 'DendrogramField', 'PeriodField', 'GraphicalSchemaField', 'GeographicalSchemaField', 'SearchStringAddition', 'ViewStatusAddition', 'SearchControlAddition']);
const SKIP_PROPS = new Set(['ChildItems', 'ExtendedTooltip', 'ContextMenu', 'Events', 'AutoCommandBar', 'SearchStringAddition', 'ViewStatusAddition', 'SearchControlAddition']);

const stats = {
  meta: { root, forms: forms.length, byOrigin: {}, byKind: {} },
  formProps: {}, // kind -> prop -> value -> count
  elementProps: {}, // origin -> elemType -> prop -> value -> count
  elementCount: {}, // origin -> elemType -> count
  groupNames: {}, // origin|kind -> name -> count
  topLevel: {}, // origin|kind -> sequence signature -> count
  topLevelItems: {}, // origin|kind -> "type:name" -> count
  pageTitles: {},
  styleRefs: {}, // origin -> ref -> count
  colorRefs: {},
  fontRefs: {},
  stdPictures: {},
  regions: {}, // origin|kind -> region -> count
  onCreateCalls: {}, // origin|kind -> call -> count
  handlerNaming: { total: 0, match: 0, samples: [] },
  fieldNaming: { total: 0, equalsPath: 0, tableColumnPrefixed: 0, tableColumns: 0, samplesOff: [] },
  autoCommandBar: {},
  commandBarItems: {}, // origin|kind -> name -> count
  attributes: {}, // origin|kind -> main attr name -> count
  condAppearance: {}, // origin|kind -> count of forms with ConditionalAppearance
  formEvents: {}, // origin|kind -> event -> count
  depth: {}, // origin|kind -> depth -> count
  examples: {}, // origin|kind -> [paths]
};
function inc(obj, ...keys) {
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) { o[keys[i]] ??= {}; o = o[keys[i]]; }
  const k = keys[keys.length - 1];
  o[k] = (o[k] ?? 0) + 1;
}

function formKind(f, formNode) {
  const attrs = child(formNode, 'Attributes');
  let main = null; let mainType = '';
  if (attrs) for (const a of children(attrs)) {
    if (a.tag !== 'Attribute') continue;
    if (child(a, 'MainAttribute') && text(child(a, 'MainAttribute')) === 'true') {
      main = a.attrs.name;
      const t = child(a, 'Type');
      mainType = t ? children(t).map((x) => text(x) ?? '').join(' ') : '';
    }
  }
  let kind = 'aux';
  if (/DynamicList/.test(mainType)) kind = f.role === 'DefaultChoiceForm' || /Выбор/.test(f.form) ? 'choice' : 'list';
  else if (/(DocumentObject|CatalogObject|ChartOfCharacteristicTypesObject|ChartOfAccountsObject|ChartOfCalculationTypesObject|BusinessProcessObject|TaskObject|ExchangePlanObject)\./.test(mainType)) kind = 'object';
  else if (/InformationRegisterRecordManager/.test(mainType)) kind = 'record';
  else if (/ReportObject/.test(mainType)) kind = 'report';
  else if (/DataProcessorObject/.test(mainType)) kind = 'processor';
  else if (/RecordSet/.test(mainType)) kind = 'recordset';
  return { kind, main, mainType };
}

const DATA_ELEMS = new Set(['InputField', 'LabelField', 'CheckBoxField', 'RadioButtonField', 'PictureField']);

function walkItems(items, ctx, depth, tableName) {
  for (const el of children(items)) {
    if (!ELEMENTS.has(el.tag)) continue;
    inc(stats.elementCount, ctx.origin, el.tag);
    for (const p of children(el)) {
      if (SKIP_PROPS.has(p.tag)) continue;
      const kids = children(p);
      let v = text(p);
      if (v === null && kids.length) v = kids[0].tag === 'v8:item' ? '<ml>' : `<${kids[0].tag}>`;
      if (p.attrs.ref) v = p.attrs.ref;
      if (p.tag === 'Title' || p.tag === 'ToolTip' || p.tag === 'InputHint') v = '<text>';
      if (p.tag === 'DataPath' || p.tag === 'CommandName') v = '<path>';
      if (p.tag === 'Width' || p.tag === 'Height' || p.tag === 'MaxWidth' || p.tag === 'HeightInTableRows') v = String(v);
      inc(stats.elementProps, ctx.origin, el.tag, p.tag, String(v).slice(0, 60));
      // style references
      for (const m of JSON.stringify(p.kids).matchAll(/"(style:[^"]+)"/g)) inc(stats.styleRefs, ctx.origin, m[1]);
      for (const m of JSON.stringify(p.kids).matchAll(/"((web|win):[^"]+)"/g)) inc(stats.colorRefs, ctx.origin, m[1]);
      if (p.attrs.ref && /^style:/.test(p.attrs.ref)) inc(stats.styleRefs, ctx.origin, `${p.tag}=${p.attrs.ref}`);
      if (p.tag === 'Font' || p.tag === 'TitleFont') inc(stats.fontRefs, ctx.origin, JSON.stringify(p.attrs).slice(0, 100));
      if (p.tag === 'Picture') { const r = child(p, 'xr:Ref'); if (r) inc(stats.stdPictures, ctx.origin, text(r)); }
    }
    if (['UsualGroup', 'Pages', 'Page', 'ButtonGroup', 'CommandBar', 'Popup', 'ColumnGroup'].includes(el.tag)) inc(stats.groupNames, ctx.key, `${el.tag}:${el.attrs.name}`);
    if (el.tag === 'Page') inc(stats.pageTitles, ctx.key, ru(child(el, 'Title')) ?? `(${el.attrs.name})`);
    if (DATA_ELEMS.has(el.tag)) {
      const dp = child(el, 'DataPath');
      if (dp) {
        const path = text(dp) ?? '';
        const last = path.split('.').pop();
        if (tableName) {
          stats.fieldNaming.tableColumns++;
          if (el.attrs.name === tableName + last) stats.fieldNaming.tableColumnPrefixed++;
        } else {
          stats.fieldNaming.total++;
          if (el.attrs.name === last) stats.fieldNaming.equalsPath++;
          else if (stats.fieldNaming.samplesOff.length < 60 && ctx.origin === 'unf') stats.fieldNaming.samplesOff.push(`${el.attrs.name} <- ${path}`);
        }
      }
    }
    const ev = child(el, 'Events');
    if (ev) for (const e of children(ev)) {
      stats.handlerNaming.total++;
      const h = text(e);
      if (h === el.attrs.name + e.attrs.name) stats.handlerNaming.match++;
      else if (stats.handlerNaming.samples.length < 60 && ctx.origin === 'unf') stats.handlerNaming.samples.push(`${el.attrs.name}.${e.attrs.name} -> ${h}`);
    }
    const ci = child(el, 'ChildItems');
    if (ci) { inc(stats.depth, ctx.key, depth + 1); walkItems(ci, ctx, depth + 1, el.tag === 'Table' ? el.attrs.name : tableName); }
  }
}

let done = 0;
const t0 = Date.now();
for (const f of forms) {
  let raw;
  try { raw = parser.parse(readFileSync(f.path, 'utf8')); } catch { continue; }
  const formRaw = raw.find((r) => 'Form' in r);
  if (!formRaw) continue;
  const formNode = node(formRaw);
  const ref = f.ownerType === 'CommonForm' ? `CommonForm.${f.form}` : f.owner;
  const org = origin(ref);
  const { kind, main } = formKind(f, formNode);
  const sub = ['object', 'list', 'choice'].includes(kind) && ['Document', 'Catalog'].includes(f.ownerType) ? '-' + f.ownerType : '';
  const key = `${org}|${f.ownerType === 'CommonForm' ? 'common-' + kind : kind + sub}`;
  const ctx = { origin: org, key };
  inc(stats.meta.byOrigin, org); inc(stats.meta.byKind, key);
  (stats.examples[key] ??= []).length < 400 && stats.examples[key].push(f.path.slice(root.length + 1));
  inc(stats.attributes, key, main ?? '(none)');
  for (const p of children(formNode)) {
    if (['ChildItems', 'Attributes', 'Commands', 'AutoCommandBar', 'Events', 'Parameters', 'CommandInterface', 'CommandSet'].includes(p.tag)) continue;
    let v = text(p);
    if (v === null) v = children(p)[0]?.tag === 'v8:item' ? '<ml>' : '<complex>';
    if (p.tag === 'Title') v = '<text>';
    inc(stats.formProps, key, p.tag, String(v).slice(0, 60));
  }
  const acb = child(formNode, 'AutoCommandBar');
  if (acb) {
    const af = child(acb, 'Autofill');
    inc(stats.autoCommandBar, key, `Autofill=${af ? text(af) : 'default(true)'}`);
    const hal = child(acb, 'HorizontalAlign'); if (hal) inc(stats.autoCommandBar, key, `HorizontalAlign=${text(hal)}`);
    const ci = child(acb, 'ChildItems');
    if (ci) for (const c of children(ci)) inc(stats.commandBarItems, key, `${c.tag}:${c.attrs.name}`);
  }
  const ev = child(formNode, 'Events');
  if (ev) for (const e of children(ev)) inc(stats.formEvents, key, `${e.attrs.name}${text(e) === e.attrs.name ? '' : ' -> ' + text(e)}`);
  if (child(formNode, 'Attributes') && JSON.stringify(formRaw).includes('ConditionalAppearance')) inc(stats.condAppearance, key, 'forms');
  const items = child(formNode, 'ChildItems');
  if (items) {
    const top = children(items).filter((c) => ELEMENTS.has(c.tag));
    inc(stats.topLevel, key, top.map((c) => c.tag).join(' > '));
    for (const c of top) inc(stats.topLevelItems, key, `${c.tag}:${c.attrs.name}`);
    walkItems(items, ctx, 0, null);
  }
  // module
  const mod = join(f.path, '..', 'Form', 'Module.bsl');
  if (existsSync(mod)) {
    const code = readFileSync(mod, 'utf8');
    for (const m of code.matchAll(/^\s*#Область\s+(\S+)/gm)) inc(stats.regions, key, m[1]);
    const oc = code.match(/Процедура\s+ПриСозданииНаСервере\s*\([^)]*\)([\s\S]*?)КонецПроцедуры/);
    if (oc) for (const m of oc[1].matchAll(/^\s*([А-Яа-яЁёA-Za-z0-9_]+\.[А-Яа-яЁёA-Za-z0-9_]+)\(/gm)) inc(stats.onCreateCalls, key, m[1]);
  }
  if (++done % 500 === 0) process.stderr.write(`${done}/${forms.length} ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
}
stats.meta.overlap = overlap;
writeFileSync(outFile, JSON.stringify(stats, null, 1));
process.stderr.write(`done ${done} in ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
