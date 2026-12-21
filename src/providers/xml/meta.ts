import { resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { asArray, getLocalString, getRootMetaObject, readXmlDocument } from './parser.js';

export const METADATA_OBJECT_TYPES = [
  'Language',
  'Subsystem',
  'StyleItem',
  'Style',
  'CommonPicture',
  'SessionParameter',
  'Role',
  'CommonTemplate',
  'FilterCriterion',
  'CommonModule',
  'CommonAttribute',
  'ExchangePlan',
  'XDTOPackage',
  'WebService',
  'HTTPService',
  'WSReference',
  'EventSubscription',
  'ScheduledJob',
  'SettingsStorage',
  'FunctionalOption',
  'FunctionalOptionsParameter',
  'DefinedType',
  'CommonCommand',
  'CommandGroup',
  'Constant',
  'CommonForm',
  'Catalog',
  'Document',
  'DocumentNumerator',
  'Sequence',
  'DocumentJournal',
  'Enum',
  'Report',
  'DataProcessor',
  'InformationRegister',
  'AccumulationRegister',
  'ChartOfCharacteristicTypes',
  'ChartOfAccounts',
  'AccountingRegister',
  'ChartOfCalculationTypes',
  'CalculationRegister',
  'BusinessProcess',
  'Task',
  'ExternalDataSource',
] as const;

export interface MetadataAttributeInfo {
  readonly name: string;
  readonly synonym?: string;
  readonly types: readonly string[];
}

export interface MetadataObjectInfo {
  readonly filePath: string;
  readonly type: string;
  readonly uuid?: string;
  readonly formatVersion?: string;
  readonly name: string;
  readonly synonym?: string;
  readonly comment?: string;
  readonly attributes: readonly MetadataAttributeInfo[];
  readonly dimensions: readonly MetadataAttributeInfo[];
  readonly resources: readonly MetadataAttributeInfo[];
  readonly tabularSections: readonly { readonly name: string; readonly synonym?: string; readonly attributes: readonly MetadataAttributeInfo[] }[];
  readonly enumValues: readonly string[];
  readonly forms: readonly string[];
  readonly templates: readonly string[];
  readonly commands: readonly string[];
}

function extractTypes(node: unknown): string[] {
  if (!node || typeof node !== 'object') return [];
  const obj = node as Record<string, unknown>;
  return asArray(obj['v8:Type']).map(String);
}

function extractAttributeList(items: unknown): MetadataAttributeInfo[] {
  return asArray(items).map((raw) => {
    const obj = raw as Record<string, unknown>;
    const props = (obj.Properties ?? {}) as Record<string, unknown>;
    return {
      name: String(props.Name ?? ''),
      synonym: getLocalString(props.Synonym),
      types: extractTypes(props.Type),
    };
  });
}

export function metaInfo(xmlPath: string): Result<MetadataObjectInfo> {
  const abs = resolve(xmlPath);
  const docRes = readXmlDocument(abs);
  if (!docRes.ok) return docRes;

  const root = getRootMetaObject(docRes.value.parsed);
  if (!root) {
    return err('XML_ERROR', `No <MetaDataObject> root element found in ${abs}`);
  }

  const props = (root.node.Properties ?? {}) as Record<string, unknown>;
  const child = (root.node.ChildObjects ?? {}) as Record<string, unknown>;

  const tabularSections = asArray(child.TabularSection).map((raw) => {
    const ts = raw as Record<string, unknown>;
    const tsProps = (ts.Properties ?? {}) as Record<string, unknown>;
    const tsChild = (ts.ChildObjects ?? {}) as Record<string, unknown>;
    return {
      name: String(tsProps.Name ?? ''),
      synonym: getLocalString(tsProps.Synonym),
      attributes: extractAttributeList(tsChild.Attribute),
    };
  });

  const enumValues = asArray(child.EnumValue).map((raw) => {
    const ev = raw as Record<string, unknown>;
    const evProps = (ev.Properties ?? {}) as Record<string, unknown>;
    return String(evProps.Name ?? '');
  });

  const extractStringList = (node: unknown) =>
    asArray(node).map((item) => (typeof item === 'string' ? item : String((item as Record<string, unknown>)['#text'] ?? '')));

  return ok({
    filePath: abs,
    type: root.type,
    uuid: typeof root.node['@_uuid'] === 'string' ? root.node['@_uuid'] : undefined,
    formatVersion: root.version,
    name: String(props.Name ?? ''),
    synonym: getLocalString(props.Synonym),
    comment: props.Comment ? String(props.Comment) : undefined,
    attributes: extractAttributeList(child.Attribute),
    dimensions: extractAttributeList(child.Dimension),
    resources: extractAttributeList(child.Resource),
    tabularSections,
    enumValues,
    forms: extractStringList(child.Form),
    templates: extractStringList(child.Template),
    commands: extractStringList(child.Command),
  });
}

export function metaValidate(xmlPath: string): Result<{ readonly filePath: string; readonly valid: boolean; readonly type?: string; readonly name?: string; readonly issues: readonly string[] }> {
  const res = metaInfo(xmlPath);
  if (!res.ok) {
    return ok({ filePath: resolve(xmlPath), valid: false, issues: [res.error.message] });
  }
  const issues: string[] = [];
  if (!res.value.name) issues.push('Missing <Name> property.');
  if (!res.value.uuid) issues.push('Missing uuid attribute on metadata root node.');
  const seen = new Set<string>();
  for (const attr of [...res.value.attributes, ...res.value.dimensions, ...res.value.resources]) {
    const key = attr.name.toLowerCase();
    if (!attr.name) issues.push('Unnamed attribute/dimension/resource found.');
    if (key && seen.has(key)) issues.push(`Duplicate field name: ${attr.name}`);
    seen.add(key);
  }
  return ok({ filePath: res.value.filePath, valid: issues.length === 0, type: res.value.type, name: res.value.name, issues });
}
