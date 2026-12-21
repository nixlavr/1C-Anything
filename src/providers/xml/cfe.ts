import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';
import { V8_NAMESPACES, escXmlText, newUuid, write1CXmlFile } from './parser.js';
import { cfInfo } from './cf.js';

export interface ExtensionInterceptor {
  readonly file: string;
  readonly annotation: string;
  readonly methodName: string;
  readonly targetMethod: string;
  readonly line: number;
}

export function cfeInit(options: {
  readonly outputDir: string;
  readonly name: string;
  readonly synonym?: string;
  readonly namePrefix?: string;
  readonly purpose?: 'Customization' | 'AddOn' | 'Patch';
  readonly compatibilityMode?: string;
  readonly formatVersion?: string;
}): Result<{ readonly configPath: string; readonly outputDir: string; readonly uuid: string }> {
  const outputDir = resolve(options.outputDir);
  const name = options.name.trim();
  if (!name) return err('INVALID_INPUT', 'Extension name must not be empty.');

  const synonym = options.synonym ?? name;
  const prefix = options.namePrefix ?? `${name}_`;
  const purpose = options.purpose ?? 'Customization';
  const compat = options.compatibilityMode ?? 'Version8_3_24';
  const formatVersion = options.formatVersion ?? '2.17';
  const cfgUuid = newUuid();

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
\t\t\t<ObjectBelonging>Adopted</ObjectBelonging>
\t\t\t<Name>${escXmlText(name)}</Name>
\t\t\t<Synonym>
\t\t\t\t<v8:item>
\t\t\t\t\t<v8:lang>ru</v8:lang>
\t\t\t\t\t<v8:content>${escXmlText(synonym)}</v8:content>
\t\t\t\t</v8:item>
\t\t\t</Synonym>
\t\t\t<Comment/>
\t\t\t<ConfigurationExtensionPurpose>${escXmlText(purpose)}</ConfigurationExtensionPurpose>
\t\t\t<KeepMappingToExtendedConfigurationObjectsByIDs>true</KeepMappingToExtendedConfigurationObjectsByIDs>
\t\t\t<NamePrefix>${escXmlText(prefix)}</NamePrefix>
\t\t\t<ConfigurationExtensionCompatibilityMode>${escXmlText(compat)}</ConfigurationExtensionCompatibilityMode>
\t\t\t<DefaultRunMode>ManagedApplication</DefaultRunMode>
\t\t\t<UsePurposes>
\t\t\t\t<v8:Value xsi:type="app:ApplicationUsePurpose">PlatformApplication</v8:Value>
\t\t\t</UsePurposes>
\t\t\t<ScriptVariant>Russian</ScriptVariant>
\t\t\t<DefaultLanguage>Language.Русский</DefaultLanguage>
\t\t</Properties>
\t\t<ChildObjects>
\t\t\t<Language>Русский</Language>
\t\t</ChildObjects>
\t</Configuration>
</MetaDataObject>`;

  const langXml = `<?xml version="1.0" encoding="UTF-8"?>
<MetaDataObject ${V8_NAMESPACES} version="${escXmlText(formatVersion)}">
\t<Language uuid="${newUuid()}">
\t\t<InternalInfo/>
\t\t<Properties>
\t\t\t<ObjectBelonging>Adopted</ObjectBelonging>
\t\t\t<Name>Русский</Name>
\t\t\t<LanguageCode>ru</LanguageCode>
\t\t</Properties>
\t</Language>
</MetaDataObject>`;

  const configPath = join(outputDir, 'Configuration.xml');
  mkdirSync(join(outputDir, 'Languages'), { recursive: true });
  write1CXmlFile(configPath, xml);
  write1CXmlFile(join(outputDir, 'Languages', 'Русский.xml'), langXml);
  return ok({ configPath, outputDir, uuid: cfgUuid });
}

function collectBslFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectBslFiles(full, acc);
    } else if (entry.name.toLowerCase().endsWith('.bsl')) {
      acc.push(full);
    }
  }
  return acc;
}

export function cfeScanInterceptors(extensionDir: string): Result<{
  readonly info: ReturnType<typeof cfInfo> extends Result<infer T> ? T : never;
  readonly interceptors: readonly ExtensionInterceptor[];
}> {
  const infoRes = cfInfo(extensionDir);
  if (!infoRes.ok) return infoRes;

  const baseDir = infoRes.value.filePath.toLowerCase().endsWith('.xml')
    ? resolve(infoRes.value.filePath, '..')
    : resolve(extensionDir);
  const bslFiles = collectBslFiles(baseDir);
  const interceptors: ExtensionInterceptor[] = [];
  const annRe = /^\s*(&(?:Перед|После|Вместо|ИзменениеИКонтроль|Before|After|Around|ChangeAndValidate))\s*\(\s*"([^"]+)"\s*\)/i;
  const procRe = /^\s*(?:Процедура|Функция|Procedure|Function)\s+([a-zA-Zа-яА-ЯёЁ0-9_]+)/i;

  for (const file of bslFiles) {
    const lines = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(annRe);
      if (!m) continue;
      let methodName = '';
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j++) {
        const pm = lines[j].match(procRe);
        if (pm) {
          methodName = pm[1];
          break;
        }
      }
      interceptors.push({
        file,
        annotation: m[1],
        targetMethod: m[2],
        methodName,
        line: i + 1,
      });
    }
  }

  return ok({ info: infoRes.value, interceptors });
}
