import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cfInit } from '../../src/providers/xml/index.js';
import { V8_NAMESPACES, newUuid, write1CXmlFile } from '../../src/providers/xml/parser.js';

export const FIXTURE_USER = 'Tester';

const syn = (text: string) =>
  `<Synonym><v8:item><v8:lang>ru</v8:lang><v8:content>${text}</v8:content></v8:item></Synonym>`;

const generated = (prefix: string, name: string, kinds: readonly string[]) =>
  `<InternalInfo>${kinds
    .map(
      (kind) =>
        `<xr:GeneratedType name="${prefix}${kind}.${name}" category="${kind}"><xr:TypeId>${newUuid()}</xr:TypeId><xr:ValueId>${newUuid()}</xr:ValueId></xr:GeneratedType>`,
    )
    .join('')}</InternalInfo>`;

const OBJECT_KINDS = ['Object', 'Ref', 'Selection', 'List', 'Manager'];
const number = (digits: number, fraction: number) =>
  `<v8:Type>xs:decimal</v8:Type><v8:NumberQualifiers><v8:Digits>${digits}</v8:Digits><v8:FractionDigits>${fraction}</v8:FractionDigits><v8:AllowedSign>Any</v8:AllowedSign></v8:NumberQualifiers>`;
const string = (length: number) =>
  `<v8:Type>xs:string</v8:Type><v8:StringQualifiers><v8:Length>${length}</v8:Length><v8:AllowedLength>Variable</v8:AllowedLength></v8:StringQualifiers>`;

const attribute = (name: string, title: string, type: string) =>
  `<Attribute uuid="${newUuid()}"><Properties><Name>${name}</Name>${syn(title)}<Type>${type}</Type></Properties></Attribute>`;

const wrap = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<MetaDataObject ${V8_NAMESPACES} version="2.17">\n${body}\n</MetaDataObject>`;

/** Writes a minimal configuration (one catalog, one document with a tabular section) for live TestClient tests. */
export function writeFixtureConfig(outputDir: string): void {
  const init = cfInit({ outputDir, name: 'TestClientDemo', synonym: 'Демо TestClient' });
  if (!init.ok) throw new Error(init.error.message);

  const cfgPath = join(outputDir, 'Configuration.xml');
  const cfg = readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, '');
  write1CXmlFile(
    cfgPath,
    cfg.replace(
      '<Language>Русский</Language>',
      '<Language>Русский</Language>\n\t\t\t<Role>ПолныеПрава</Role>\n\t\t\t<Catalog>Номенклатура</Catalog>\n\t\t\t<Document>ПоступлениеТоваров</Document>',
    ),
  );

  write1CXmlFile(
    join(outputDir, 'Roles', 'ПолныеПрава.xml'),
    wrap(`<Role uuid="${newUuid()}"><Properties><Name>ПолныеПрава</Name>${syn('Полные права')}</Properties></Role>`),
  );
  const rights = (object: string, names: readonly string[]) =>
    `<object><name>${object}</name>${names.map((n) => `<right><name>${n}</name><value>true</value></right>`).join('')}</object>`;
  const dataRights = ['Read', 'Insert', 'Update', 'Delete', 'View', 'Edit', 'InputByString', 'InteractiveInsert'];
  write1CXmlFile(
    join(outputDir, 'Roles', 'ПолныеПрава', 'Ext', 'Rights.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<Rights xmlns="http://v8.1c.ru/8.2/roles" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="Rights" version="2.17">
<setForNewObjects>true</setForNewObjects><setForAttributesByDefault>true</setForAttributesByDefault><independentRightsOfChildObjects>false</independentRightsOfChildObjects>
${rights('Configuration.TestClientDemo', ['Administration', 'DataAdministration', 'UpdateDataBaseConfiguration', 'ExclusiveMode', 'ActiveUsers', 'ThinClient', 'ThickClient', 'WebClient', 'MainWindowModeNormal', 'SaveUserData', 'InteractiveOpenExtDataProcessors', 'InteractiveOpenExtReports', 'Output'])}
${rights('Catalog.Номенклатура', dataRights)}
${rights('Document.ПоступлениеТоваров', [...dataRights, 'Posting', 'UndoPosting', 'InteractivePosting', 'InteractiveChangeOfPosted'])}
</Rights>`,
  );

  write1CXmlFile(
    join(outputDir, 'Catalogs', 'Номенклатура.xml'),
    wrap(`<Catalog uuid="${newUuid()}">${generated('Catalog', 'Номенклатура', OBJECT_KINDS)}
<Properties><Name>Номенклатура</Name>${syn('Номенклатура')}
<UseStandardCommands>true</UseStandardCommands><CodeLength>9</CodeLength><DescriptionLength>100</DescriptionLength>
<CodeType>String</CodeType><Autonumbering>true</Autonumbering><DefaultPresentation>AsDescription</DefaultPresentation><EditType>InDialog</EditType>
<InputByString><xr:Field>Catalog.Номенклатура.StandardAttribute.Description</xr:Field></InputByString>
<ObjectPresentation><v8:item><v8:lang>ru</v8:lang><v8:content>Товар</v8:content></v8:item></ObjectPresentation>
</Properties><ChildObjects>${attribute('Услуга', 'Услуга', '<v8:Type>xs:boolean</v8:Type>')}</ChildObjects></Catalog>`),
  );

  const doc = 'ПоступлениеТоваров';
  const row = (kind: string) =>
    `<xr:GeneratedType name="Document${kind}.${doc}.Товары" category="${kind}"><xr:TypeId>${newUuid()}</xr:TypeId><xr:ValueId>${newUuid()}</xr:ValueId></xr:GeneratedType>`;
  write1CXmlFile(
    join(outputDir, 'Documents', `${doc}.xml`),
    wrap(`<Document uuid="${newUuid()}">${generated('Document', doc, OBJECT_KINDS)}
<Properties><Name>${doc}</Name>${syn('Поступление товаров')}
<UseStandardCommands>true</UseStandardCommands><NumberType>String</NumberType><NumberLength>9</NumberLength><Autonumbering>true</Autonumbering>
<Posting>Allow</Posting><RealTimePosting>Deny</RealTimePosting>
</Properties><ChildObjects>${attribute('Комментарий', 'Комментарий', string(200))}
<TabularSection uuid="${newUuid()}"><InternalInfo>${row('TabularSection')}${row('TabularSectionRow')}</InternalInfo>
<Properties><Name>Товары</Name>${syn('Товары')}</Properties><ChildObjects>
${attribute('Номенклатура', 'Номенклатура', '<v8:Type>cfg:CatalogRef.Номенклатура</v8:Type>')}
${attribute('Количество', 'Количество', number(15, 0))}
${attribute('Цена', 'Цена', number(15, 2))}
${attribute('Сумма', 'Сумма', number(15, 2))}
</ChildObjects></TabularSection></ChildObjects></Document>`),
  );

  // Opening the external TestManager data processor triggers a security warning for users with
  // "Защита от опасных действий". An infobase without users cannot switch it off, so create a test user.
  mkdirSync(join(outputDir, 'Ext'), { recursive: true });
  writeFileSync(
    join(outputDir, 'Ext', 'SessionModule.bsl'),
    `\uFEFFПроцедура УстановкаПараметровСеанса(ТребуемыеПараметры)

	Если ТребуемыеПараметры = Неопределено И ПользователиИнформационнойБазы.ПолучитьПользователей().Количество() = 0 Тогда
		Пользователь = ПользователиИнформационнойБазы.СоздатьПользователя();
		Пользователь.Имя = "${FIXTURE_USER}";
		Пользователь.ПолноеИмя = "${FIXTURE_USER}";
		Пользователь.АутентификацияСтандартная = Истина;
		Пользователь.ПоказыватьВСпискеВыбора = Истина;
		Защита = Новый ОписаниеЗащитыОтОпасныхДействий;
		Защита.ПредупреждатьОбОпасныхДействиях = Ложь;
		Пользователь.ЗащитаОтОпасныхДействий = Защита;
		Пользователь.Роли.Добавить(Метаданные.Роли.ПолныеПрава);
		Пользователь.Записать();
	КонецЕсли;

КонецПроцедуры
`.replace(/\n/g, '\r\n'),
    'utf8',
  );

  const moduleDir = join(outputDir, 'Documents', doc, 'Ext');
  mkdirSync(moduleDir, { recursive: true });
  writeFileSync(
    join(moduleDir, 'ObjectModule.bsl'),
    `\uFEFFПроцедура ОбработкаПроведения(Отказ, Режим)

	Для Каждого СтрокаТовары Из Товары Цикл
		Если СтрокаТовары.Количество = 0 Тогда
			Отказ = Истина;
			Сообщение = Новый СообщениеПользователю;
			Сообщение.Текст = "Не указано количество в строке " + СтрокаТовары.НомерСтроки;
			Сообщение.Сообщить();
		КонецЕсли;
	КонецЦикла;

КонецПроцедуры
`.replace(/\n/g, '\r\n'),
    'utf8',
  );
}
