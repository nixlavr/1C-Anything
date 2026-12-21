import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { asArray, getLocalString, readXmlDocument } from './parser.js';

export interface FormElementSummary {
  readonly kind: string;
  readonly name: string;
  readonly dataPath?: string;
  readonly title?: string;
  readonly commandName?: string;
  readonly events: readonly { readonly name: string; readonly handler: string }[];
  readonly children: readonly FormElementSummary[];
}

export interface FormInfo {
  readonly filePath: string;
  readonly title?: string;
  readonly version?: string;
  readonly attributes: readonly { readonly name: string; readonly main?: boolean; readonly types: readonly string[] }[];
  readonly commands: readonly { readonly name: string; readonly title?: string; readonly action?: string }[];
  readonly events: readonly { readonly name: string; readonly handler: string }[];
  readonly elements: readonly FormElementSummary[];
  readonly elementCount: number;
  readonly modulePath?: string;
}

const ELEMENT_TAGS = new Set([
  'InputField',
  'LabelField',
  'LabelDecoration',
  'PictureDecoration',
  'PictureField',
  'CheckBoxField',
  'RadioButtonField',
  'CalendarField',
  'SpreadSheetDocumentField',
  'HTMLDocumentField',
  'TextDocumentField',
  'FormattedDocumentField',
  'Table',
  'Button',
  'Popup',
  'UsualGroup',
  'Pages',
  'Page',
  'CommandBar',
  'ButtonGroup',
  'ColumnGroup',
  'ProgressBarField',
  'TrackBarField',
  'PeriodField',
  'ChartField',
  'PlannerField',
]);

function extractEvents(node: Record<string, unknown>): { name: string; handler: string }[] {
  const eventsContainer = node.Events as Record<string, unknown> | undefined;
  if (!eventsContainer) return [];
  return asArray(eventsContainer.Event).map((ev) => {
    const obj = ev as Record<string, unknown>;
    return {
      name: String(obj['@_name'] ?? ''),
      handler: String(obj['#text'] ?? ''),
    };
  });
}

function extractElements(container: Record<string, unknown> | undefined): { list: FormElementSummary[]; count: number } {
  if (!container) return { list: [], count: 0 };
  const list: FormElementSummary[] = [];
  let count = 0;
  for (const [key, val] of Object.entries(container)) {
    if (!ELEMENT_TAGS.has(key)) continue;
    for (const item of asArray(val)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const childRes = extractElements(obj.ChildItems as Record<string, unknown> | undefined);
      count += 1 + childRes.count;
      list.push({
        kind: key,
        name: String(obj['@_name'] ?? ''),
        dataPath: obj.DataPath ? String(obj.DataPath) : undefined,
        title: getLocalString(obj.Title),
        commandName: obj.CommandName ? String(obj.CommandName) : undefined,
        events: extractEvents(obj),
        children: childRes.list,
      });
    }
  }
  return { list, count };
}

function resolveFormXml(pathOrDir: string): string {
  const abs = resolve(pathOrDir);
  if (abs.toLowerCase().endsWith('.xml')) return abs;
  const nested = join(abs, 'Ext', 'Form.xml');
  return existsSync(nested) ? nested : join(abs, 'Form.xml');
}

export function formInfo(pathOrFile: string): Result<FormInfo> {
  const xmlPath = resolveFormXml(pathOrFile);
  const docRes = readXmlDocument(xmlPath);
  if (!docRes.ok) return docRes;

  const form = docRes.value.parsed.Form as Record<string, unknown> | undefined;
  if (!form) {
    return err('XML_ERROR', `Not a valid managed 1C Form.xml: ${xmlPath}`);
  }

  const attrsContainer = (form.Attributes ?? {}) as Record<string, unknown>;
  const attributes = asArray(attrsContainer.Attribute).map((raw) => {
    const obj = raw as Record<string, unknown>;
    const typeObj = obj.Type as Record<string, unknown> | undefined;
    return {
      name: String(obj['@_name'] ?? ''),
      main: obj.MainAttribute === 'true' || obj.MainAttribute === true,
      types: typeObj ? asArray(typeObj['v8:Type']).map(String) : [],
    };
  });

  const cmdsContainer = (form.Commands ?? {}) as Record<string, unknown>;
  const commands = asArray(cmdsContainer.Command).map((raw) => {
    const obj = raw as Record<string, unknown>;
    return {
      name: String(obj['@_name'] ?? ''),
      title: getLocalString(obj.Title),
      action: obj.Action ? String(obj.Action) : undefined,
    };
  });

  const elementsRes = extractElements(form.ChildItems as Record<string, unknown> | undefined);
  const moduleCandidate = join(dirname(xmlPath), 'Form', 'Module.bsl');

  return ok({
    filePath: xmlPath,
    title: getLocalString(form.Title),
    version: typeof form['@_version'] === 'string' ? form['@_version'] : undefined,
    attributes,
    commands,
    events: extractEvents(form),
    elements: elementsRes.list,
    elementCount: elementsRes.count,
    ...(existsSync(moduleCandidate) ? { modulePath: moduleCandidate } : {}),
  });
}

function collectHandlers(elements: readonly FormElementSummary[], out: Set<string>): void {
  for (const el of elements) {
    for (const ev of el.events) {
      if (ev.handler) out.add(ev.handler);
    }
    collectHandlers(el.children, out);
  }
}

export function formValidate(pathOrFile: string): Result<{ readonly filePath: string; readonly valid: boolean; readonly issues: readonly string[]; readonly checkedHandlers: number }> {
  const infoRes = formInfo(pathOrFile);
  if (!infoRes.ok) {
    return ok({ filePath: resolveFormXml(pathOrFile), valid: false, issues: [infoRes.error.message], checkedHandlers: 0 });
  }
  const issues: string[] = [];
  const handlers = new Set<string>();
  for (const ev of infoRes.value.events) if (ev.handler) handlers.add(ev.handler);
  for (const cmd of infoRes.value.commands) if (cmd.action) handlers.add(cmd.action);
  collectHandlers(infoRes.value.elements, handlers);

  if (handlers.size > 0 && infoRes.value.modulePath) {
    const bsl = readFileSync(infoRes.value.modulePath, 'utf8').toLowerCase();
    for (const handler of handlers) {
      const re = new RegExp(`(?:процедура|функция|procedure|function)\\s+${handler.toLowerCase()}\\s*\\(`, 'i');
      if (!re.test(bsl)) {
        issues.push(`Handler "${handler}" referenced in Form.xml was not found in Module.bsl`);
      }
    }
  } else if (handlers.size > 0 && !infoRes.value.modulePath) {
    issues.push(`Form declares ${handlers.size} handler(s) but Form/Module.bsl was not found.`);
  }

  return ok({
    filePath: infoRes.value.filePath,
    valid: issues.length === 0,
    issues,
    checkedHandlers: handlers.size,
  });
}
