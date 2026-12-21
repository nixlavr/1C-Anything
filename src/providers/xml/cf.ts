import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import {
  V8_NAMESPACES,
  asArray,
  escXmlText,
  getLocalString,
  newUuid,
  readXmlDocument,
  write1CXmlFile,
} from './parser.js';

export interface ConfigInfo {
  readonly filePath: string;
  readonly formatVersion?: string;
  readonly name: string;
  readonly synonym?: string;
  readonly version?: string;
  readonly vendor?: string;
  readonly compatibilityMode?: string;
  readonly defaultLanguage?: string;
  readonly defaultRunMode?: string;
  readonly isExtension: boolean;
  readonly extensionPurpose?: string;
  readonly namePrefix?: string;
  readonly childCounts: Record<string, number>;
  readonly childObjects: Record<string, string[]>;
  readonly totalObjects: number;
}

function resolveConfigXml(inputPath: string): string {
  const abs = resolve(inputPath);
  if (abs.toLowerCase().endsWith('.xml')) return abs;
  return join(abs, 'Configuration.xml');
}

export function cfInfo(configDirOrFile: string): Result<ConfigInfo> {
  const xmlPath = resolveConfigXml(configDirOrFile);
  const docRes = readXmlDocument(xmlPath);
  if (!docRes.ok) return docRes;

  const metaObj = docRes.value.parsed.MetaDataObject as Record<string, unknown> | undefined;
  const cfg = metaObj?.Configuration as Record<string, unknown> | undefined;
  if (!cfg) {
    return err('XML_ERROR', `Not a valid 1C Configuration.xml: ${xmlPath}`);
  }

  const props = (cfg.Properties ?? {}) as Record<string, unknown>;
  const childNode = (cfg.ChildObjects ?? {}) as Record<string, unknown>;
  const childCounts: Record<string, number> = {};
  const childObjects: Record<string, string[]> = {};
  let totalObjects = 0;

  for (const [type, val] of Object.entries(childNode)) {
    const list = asArray(val).map((item) => (typeof item === 'string' ? item : String((item as Record<string, unknown>)['#text'] ?? '')));
    if (list.length > 0) {
      childCounts[type] = list.length;
      childObjects[type] = list;
      totalObjects += list.length;
    }
  }

  const extPurpose = props.ConfigurationExtensionPurpose ? String(props.ConfigurationExtensionPurpose) : undefined;

  return ok({
    filePath: xmlPath,
    formatVersion: typeof metaObj?.['@_version'] === 'string' ? metaObj['@_version'] : undefined,
    name: String(props.Name ?? ''),
    synonym: getLocalString(props.Synonym),
    version: props.Version ? String(props.Version) : undefined,
    vendor: props.Vendor ? String(props.Vendor) : undefined,
    compatibilityMode: props.CompatibilityMode ? String(props.CompatibilityMode) : undefined,
    defaultLanguage: props.DefaultLanguage ? String(props.DefaultLanguage) : undefined,
    defaultRunMode: props.DefaultRunMode ? String(props.DefaultRunMode) : undefined,
    isExtension: Boolean(extPurpose || props.ObjectBelonging === 'Adopted'),
    extensionPurpose: extPurpose,
    namePrefix: props.NamePrefix ? String(props.NamePrefix) : undefined,
    childCounts,
    childObjects,
    totalObjects,
  });
}

export function cfInit(options: {
  readonly outputDir: string;
  readonly name: string;
  readonly synonym?: string;
  readonly version?: string;
  readonly vendor?: string;
  readonly compatibilityMode?: string;
  readonly formatVersion?: string;
}): Result<{ readonly configPath: string; readonly outputDir: string; readonly uuid: string }> {
  const outputDir = resolve(options.outputDir);
  const name = options.name.trim();
  if (!name) {
    return err('INVALID_INPUT', 'Configuration name must not be empty.');
  }

  const synonym = options.synonym ?? name;
  const formatVersion = options.formatVersion ?? '2.17';
  const compat = options.compatibilityMode ?? 'Version8_3_24';
  const cfgUuid = newUuid();
  const langUuid = newUuid();

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<MetaDataObject ${V8_NAMESPACES} version="${escXmlText(formatVersion)}">
\t<Configuration uuid="${cfgUuid}">
\t\t<InternalInfo>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>9cd510cd-abfc-11d4-9434-004095e12fc7</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>9fcd25a0-4822-11d4-9414-008048da11f9</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>e3687481-0a87-462c-a166-9f34594f9bba</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>9de14907-ec23-4a07-96f0-85521cb6b53b</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>51f2d5d8-ea4d-4064-8892-82951750031e</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>e68182ea-4237-4383-967f-90c1e3370bc7</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>fb282519-d103-4dd3-bc12-cb271d631dfc</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t</InternalInfo>
\t\t<Properties>
\t\t\t<Name>${escXmlText(name)}</Name>
\t\t\t<Synonym>
\t\t\t\t<v8:item>
\t\t\t\t\t<v8:lang>ru</v8:lang>
\t\t\t\t\t<v8:content>${escXmlText(synonym)}</v8:content>
\t\t\t\t</v8:item>
\t\t\t</Synonym>
\t\t\t<Comment/>
\t\t\t<NamePrefix/>
\t\t\t<DefaultRunMode>ManagedApplication</DefaultRunMode>
\t\t\t<UsePurposes>
\t\t\t\t<v8:Value xsi:type="app:ApplicationUsePurpose">PlatformApplication</v8:Value>
\t\t\t</UsePurposes>
\t\t\t<ScriptVariant>Russian</ScriptVariant>
\t\t\t<DefaultRoles/>
\t\t\t<Vendor>${escXmlText(options.vendor ?? '')}</Vendor>
\t\t\t<Version>${escXmlText(options.version ?? '')}</Version>
\t\t\t<DefaultLanguage>Language.Русский</DefaultLanguage>
\t\t\t<CompatibilityMode>${escXmlText(compat)}</CompatibilityMode>
\t\t</Properties>
\t\t<ChildObjects>
\t\t\t<Language>Русский</Language>
\t\t</ChildObjects>
\t</Configuration>
</MetaDataObject>`;

  const langXml = `<?xml version="1.0" encoding="UTF-8"?>
<MetaDataObject ${V8_NAMESPACES} version="${escXmlText(formatVersion)}">
\t<Language uuid="${langUuid}">
\t\t<Properties>
\t\t\t<Name>Русский</Name>
\t\t\t<Synonym>
\t\t\t\t<v8:item>
\t\t\t\t\t<v8:lang>ru</v8:lang>
\t\t\t\t\t<v8:content>Русский</v8:content>
\t\t\t\t</v8:item>
\t\t\t</Synonym>
\t\t\t<Comment/>
\t\t\t<LanguageCode>ru</LanguageCode>
\t\t</Properties>
\t</Language>
</MetaDataObject>`;

  const configPath = join(outputDir, 'Configuration.xml');
  mkdirSync(join(outputDir, 'Languages'), { recursive: true });
  mkdirSync(join(outputDir, 'Ext'), { recursive: true });
  write1CXmlFile(configPath, xml);
  write1CXmlFile(join(outputDir, 'Languages', 'Русский.xml'), langXml);
  writeFileSync(join(outputDir, 'Ext', 'ManagedApplicationModule.bsl'), '\uFEFF', 'utf8');

  return ok({ configPath, outputDir, uuid: cfgUuid });
}

export function cfValidate(configDirOrFile: string): Result<{ readonly filePath: string; readonly valid: boolean; readonly issues: readonly string[] }> {
  const infoRes = cfInfo(configDirOrFile);
  if (!infoRes.ok) {
    return ok({ filePath: resolveConfigXml(configDirOrFile), valid: false, issues: [infoRes.error.message] });
  }
  const issues: string[] = [];
  if (!infoRes.value.name) issues.push('Missing <Name> property in Configuration.xml');
  if (!infoRes.value.defaultLanguage) issues.push('Missing <DefaultLanguage> property in Configuration.xml');
  if (infoRes.value.defaultLanguage) {
    const langName = infoRes.value.defaultLanguage.replace(/^Language\./, '');
    const langFile = join(resolve(infoRes.value.filePath, '..'), 'Languages', `${langName}.xml`);
    if (!existsSync(langFile)) {
      issues.push(`Default language file missing: ${langFile}`);
    }
  }
  return ok({ filePath: infoRes.value.filePath, valid: issues.length === 0, issues });
}
