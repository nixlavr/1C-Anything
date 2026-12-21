import { resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { asArray, readXmlDocument } from './parser.js';

export interface RoleRightInfo {
  readonly object: string;
  readonly rights: readonly { readonly name: string; readonly value: boolean; readonly hasRls: boolean }[];
}

export interface RoleInfo {
  readonly filePath: string;
  readonly setForNewObjects: boolean;
  readonly setForAttributesByDefault: boolean;
  readonly independentRightsOfChildObjects: boolean;
  readonly objects: readonly RoleRightInfo[];
}

export function roleInfo(rightsXmlPath: string): Result<RoleInfo> {
  const abs = resolve(rightsXmlPath);
  const docRes = readXmlDocument(abs);
  if (!docRes.ok) return docRes;

  const rights = docRes.value.parsed.Rights as Record<string, unknown> | undefined;
  if (!rights) {
    return err('XML_ERROR', `Not a valid 1C Rights.xml: ${abs}`);
  }

  const objects: RoleRightInfo[] = asArray(rights.object).map((raw) => {
    const obj = raw as Record<string, unknown>;
    const objRights = asArray(obj.right).map((r) => {
      const rObj = r as Record<string, unknown>;
      return {
        name: String(rObj.name ?? ''),
        value: String(rObj.value ?? '') === 'true',
        hasRls: Boolean(rObj.restrictionByCondition),
      };
    });
    return {
      object: String(obj.name ?? ''),
      rights: objRights,
    };
  });

  return ok({
    filePath: abs,
    setForNewObjects: String(rights.setForNewObjects ?? '') === 'true',
    setForAttributesByDefault: String(rights.setForAttributesByDefault ?? '') === 'true',
    independentRightsOfChildObjects: String(rights.independentRightsOfChildObjects ?? '') === 'true',
    objects,
  });
}

export function skdInfo(skdXmlPath: string): Result<{
  readonly filePath: string;
  readonly dataSets: readonly { readonly name: string; readonly type?: string; readonly query?: string }[];
  readonly parameters: readonly { readonly name: string; readonly types: readonly string[] }[];
  readonly settingsVariants: readonly string[];
}> {
  const abs = resolve(skdXmlPath);
  const docRes = readXmlDocument(abs);
  if (!docRes.ok) return docRes;

  const schema = docRes.value.parsed.DataCompositionSchema as Record<string, unknown> | undefined;
  if (!schema) {
    return err('XML_ERROR', `Not a valid 1C DataCompositionSchema XML: ${abs}`);
  }

  const dataSets = asArray(schema.dataSet).map((raw) => {
    const obj = raw as Record<string, unknown>;
    return {
      name: String(obj.name ?? ''),
      type: typeof obj['@_xsi:type'] === 'string' ? obj['@_xsi:type'] : undefined,
      query: typeof obj.query === 'string' ? obj.query : undefined,
    };
  });

  const parameters = asArray(schema.parameter).map((raw) => {
    const obj = raw as Record<string, unknown>;
    const vt = obj.valueType as Record<string, unknown> | undefined;
    return {
      name: String(obj.name ?? ''),
      types: vt ? asArray(vt['v8:Type']).map(String) : [],
    };
  });

  const settingsVariants = asArray(schema.settingsVariant).map((raw) => {
    const obj = raw as Record<string, unknown>;
    return String(obj['dcsset:name'] ?? obj.name ?? '');
  });

  return ok({ filePath: abs, dataSets, parameters, settingsVariants });
}

export function subsystemInfo(xmlPath: string): Result<{
  readonly filePath: string;
  readonly name: string;
  readonly content: readonly string[];
  readonly childSubsystems: readonly string[];
  readonly includeInCommandInterface: boolean;
}> {
  const abs = resolve(xmlPath);
  const docRes = readXmlDocument(abs);
  if (!docRes.ok) return docRes;

  const meta = docRes.value.parsed.MetaDataObject as Record<string, unknown> | undefined;
  const sub = meta?.Subsystem as Record<string, unknown> | undefined;
  if (!sub) {
    return err('XML_ERROR', `Not a valid 1C Subsystem XML: ${abs}`);
  }

  const props = (sub.Properties ?? {}) as Record<string, unknown>;
  const contentObj = (props.Content ?? {}) as Record<string, unknown>;
  const content = asArray(contentObj['xr:Item']).map((item) =>
    typeof item === 'string' ? item : String((item as Record<string, unknown>)['#text'] ?? ''),
  );
  const child = (sub.ChildObjects ?? {}) as Record<string, unknown>;
  const childSubsystems = asArray(child.Subsystem).map(String);

  return ok({
    filePath: abs,
    name: String(props.Name ?? ''),
    content,
    childSubsystems,
    includeInCommandInterface: String(props.IncludeInCommandInterface ?? 'true') !== 'false',
  });
}
