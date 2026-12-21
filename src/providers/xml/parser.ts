import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { type Result, err, ok } from '../../domain/index.js';

export const V8_NAMESPACES = `xmlns="http://v8.1c.ru/8.3/MDClasses" xmlns:app="http://v8.1c.ru/8.2/managed-application/core" xmlns:cfg="http://v8.1c.ru/8.1/data/enterprise/current-config" xmlns:cmi="http://v8.1c.ru/8.2/managed-application/cmi" xmlns:ent="http://v8.1c.ru/8.1/data/enterprise" xmlns:lf="http://v8.1c.ru/8.2/managed-application/logform" xmlns:style="http://v8.1c.ru/8.1/data/ui/style" xmlns:sys="http://v8.1c.ru/8.1/data/ui/fonts/system" xmlns:v8="http://v8.1c.ru/8.1/data/core" xmlns:v8ui="http://v8.1c.ru/8.1/data/ui" xmlns:web="http://v8.1c.ru/8.1/data/ui/colors/web" xmlns:win="http://v8.1c.ru/8.1/data/ui/colors/windows" xmlns:xen="http://v8.1c.ru/8.3/xcf/enums" xmlns:xpr="http://v8.1c.ru/8.3/xcf/predef" xmlns:xr="http://v8.1c.ru/8.3/xcf/readable" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"`;

export const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  allowBooleanAttributes: true,
  parseTagValue: false,
  trimValues: true,
  processEntities: true,
});

export function newUuid(): string {
  return randomUUID();
}

export function escXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function write1CXmlFile(filePath: string, content: string): void {
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  const normalized = content.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n').replace(/\r\n$/, '');
  writeFileSync(abs, '\uFEFF' + normalized, 'utf8');
}

export function readXmlDocument(filePath: string): Result<{ readonly raw: string; readonly parsed: Record<string, unknown> }> {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    return err('NOT_FOUND', `XML file not found: ${abs}`);
  }
  try {
    const raw = readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
    const valid = XMLValidator.validate(raw, { allowBooleanAttributes: true });
    if (valid !== true) {
      return err('XML_ERROR', `Invalid XML in ${abs}: ${valid.err.msg} (line ${valid.err.line})`, {
        details: { line: valid.err.line, col: valid.err.col, code: valid.err.code },
      });
    }
    const parsed = xmlParser.parse(raw) as Record<string, unknown>;
    return ok({ raw, parsed });
  } catch (cause) {
    return err('XML_ERROR', `Failed to read/parse XML file: ${abs}`, { cause });
  }
}

export function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function getLocalString(node: unknown, preferredLang = 'ru'): string | undefined {
  if (typeof node === 'string') return node || undefined;
  if (!node || typeof node !== 'object') return undefined;
  const obj = node as Record<string, unknown>;
  const items = asArray(obj['v8:item'] as Record<string, unknown> | Record<string, unknown>[] | undefined);
  if (items.length === 0) return undefined;
  const preferred = items.find((i) => String(i['v8:lang'] ?? '').toLowerCase() === preferredLang.toLowerCase());
  const chosen = preferred ?? items[0];
  const content = chosen['v8:content'];
  return typeof content === 'string' ? content : undefined;
}

export function getRootMetaObject(parsed: Record<string, unknown>): { type: string; node: Record<string, unknown>; version?: string } | null {
  const metaDataObj = parsed.MetaDataObject as Record<string, unknown> | undefined;
  if (!metaDataObj || typeof metaDataObj !== 'object') return null;
  const version = typeof metaDataObj['@_version'] === 'string' ? metaDataObj['@_version'] : undefined;
  for (const [key, val] of Object.entries(metaDataObj)) {
    if (key.startsWith('@_')) continue;
    if (val && typeof val === 'object') {
      return { type: key, node: val as Record<string, unknown>, version };
    }
  }
  return null;
}

export function validateXmlWellFormed(filePath: string): Result<{ readonly filePath: string; readonly valid: boolean; readonly issues: readonly string[] }> {
  const res = readXmlDocument(filePath);
  if (!res.ok) {
    if (res.error.code === 'XML_ERROR') {
      return ok({ filePath: resolve(filePath), valid: false, issues: [res.error.message] });
    }
    return res;
  }
  return ok({ filePath: resolve(filePath), valid: true, issues: [] });
}
