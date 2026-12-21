import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { V8_NAMESPACES, escXmlText, newUuid, readXmlDocument, write1CXmlFile } from './parser.js';

export function initExternalObject(options: {
  readonly kind: 'epf' | 'erf';
  readonly outputDir: string;
  readonly name: string;
  readonly synonym?: string;
  readonly formatVersion?: string;
}): Result<{ readonly rootXmlPath: string; readonly modulePath: string; readonly uuid: string }> {
  const name = options.name.trim();
  if (!name) return err('INVALID_INPUT', 'Object name must not be empty.');

  const outputDir = resolve(options.outputDir);
  const synonym = options.synonym ?? name;
  const formatVersion = options.formatVersion ?? '2.17';
  const objUuid = newUuid();
  const tag = options.kind === 'epf' ? 'ExternalDataProcessor' : 'ExternalReport';
  const classId =
    options.kind === 'epf'
      ? 'c3831ec8-d8d5-4f93-8a22-f9bfae07327f'
      : 'e41aff26-25cf-4bb6-b6c1-3f478a75f374';
  const category = options.kind === 'epf' ? 'Object' : 'Object';

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<MetaDataObject ${V8_NAMESPACES} version="${escXmlText(formatVersion)}">
\t<${tag} uuid="${objUuid}">
\t\t<InternalInfo>
\t\t\t<xr:ContainedObject>
\t\t\t\t<xr:ClassId>${classId}</xr:ClassId>
\t\t\t\t<xr:ObjectId>${newUuid()}</xr:ObjectId>
\t\t\t</xr:ContainedObject>
\t\t\t<xr:GeneratedType name="${tag}Object.${escXmlText(name)}" category="${category}">
\t\t\t\t<xr:TypeId>${newUuid()}</xr:TypeId>
\t\t\t\t<xr:ValueId>${newUuid()}</xr:ValueId>
\t\t\t</xr:GeneratedType>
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
\t\t\t<DefaultForm/>
\t\t\t<AuxiliaryForm/>${options.kind === 'erf' ? '\n\t\t\t<MainDataCompositionSchema/>\n\t\t\t<DefaultSettingsForm/>\n\t\t\t<AuxiliarySettingsForm/>\n\t\t\t<DefaultVariantForm/>\n\t\t\t<VariantsStorage/>\n\t\t\t<SettingsStorage/>' : ''}
\t\t</Properties>
\t\t<ChildObjects/>
\t</${tag}>
</MetaDataObject>`;

  const rootXmlPath = join(outputDir, `${name}.xml`);
  const extDir = join(outputDir, name, 'Ext');
  const modulePath = join(extDir, 'ObjectModule.bsl');
  mkdirSync(extDir, { recursive: true });
  write1CXmlFile(rootXmlPath, xml);
  writeFileSync(
    modulePath,
    `\uFEFF#Область ПрограммныйИнтерфейс\r\n\r\n#КонецОбласти\r\n`,
    'utf8',
  );

  return ok({ rootXmlPath, modulePath, uuid: objUuid });
}

export function validateExternalObject(xmlPath: string): Result<{ readonly filePath: string; readonly kind?: string; readonly name?: string; readonly valid: boolean; readonly issues: readonly string[] }> {
  const abs = resolve(xmlPath);
  const docRes = readXmlDocument(abs);
  if (!docRes.ok) {
    return ok({ filePath: abs, valid: false, issues: [docRes.error.message] });
  }
  const meta = docRes.value.parsed.MetaDataObject as Record<string, unknown> | undefined;
  const kind = meta?.ExternalDataProcessor ? 'ExternalDataProcessor' : meta?.ExternalReport ? 'ExternalReport' : undefined;
  const issues: string[] = [];
  if (!kind) {
    issues.push('Expected <ExternalDataProcessor> or <ExternalReport> root element.');
    return ok({ filePath: abs, valid: false, issues });
  }
  const node = meta![kind] as Record<string, unknown>;
  const props = (node.Properties ?? {}) as Record<string, unknown>;
  const name = props.Name ? String(props.Name) : undefined;
  if (!name) issues.push('Missing <Name> property.');
  if (name) {
    const dir = join(resolve(abs, '..'), name);
    if (!existsSync(dir)) {
      issues.push(`Companion directory not found: ${dir}`);
    }
  }
  return ok({ filePath: abs, kind, name, valid: issues.length === 0, issues });
}
