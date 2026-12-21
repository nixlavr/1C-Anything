import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  cfInfo,
  cfInit,
  cfValidate,
  cfeInit,
  cfeScanInterceptors,
  formInfo,
  formValidate,
  initExternalObject,
  validateExternalObject,
} from '../src/providers/xml/index.js';

test('xml: cfInit writes UTF-8 BOM + CRLF and passes cfInfo/cfValidate', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-xml-cf-'));
  try {
    const initRes = cfInit({ outputDir: dir, name: 'TestConfig', synonym: 'Тестовая конфигурация' });
    assert.equal(initRes.ok, true);
    if (!initRes.ok) return;

    const raw = readFileSync(initRes.value.configPath, 'utf8');
    assert.equal(raw.charCodeAt(0), 0xfeff, 'Configuration.xml should start with UTF-8 BOM');
    assert.ok(raw.includes('\r\n'), 'Configuration.xml should use CRLF line endings');
    assert.equal(raw.match(/<xr:ClassId>/g)?.length, 7, '1C refuses to load a configuration without all 7 nodes');

    const infoRes = cfInfo(dir);
    assert.equal(infoRes.ok, true);
    if (!infoRes.ok) return;
    assert.equal(infoRes.value.name, 'TestConfig');
    assert.equal(infoRes.value.synonym, 'Тестовая конфигурация');
    assert.equal(infoRes.value.isExtension, false);
    assert.equal(infoRes.value.childCounts.Language, 1);

    const valRes = cfValidate(dir);
    assert.equal(valRes.ok, true);
    if (valRes.ok) assert.equal(valRes.value.valid, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('xml: cfeInit and cfeScanInterceptors detect BSL interceptors', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-xml-cfe-'));
  try {
    const initRes = cfeInit({ outputDir: dir, name: 'MyExt', purpose: 'Customization' });
    assert.equal(initRes.ok, true);
    const modDir = join(dir, 'CommonModules', 'TestMod', 'Ext');
    mkdirSync(modDir, { recursive: true });
    writeFileSync(
      join(modDir, 'Module.bsl'),
      '&Перед("ПриЗаписи")\nПроцедура Расш_ПриЗаписи(Отказ)\nКонецПроцедуры\n',
      'utf8',
    );
    const scanRes = cfeScanInterceptors(dir);
    assert.equal(scanRes.ok, true);
    if (!scanRes.ok) return;
    assert.equal(scanRes.value.info.isExtension, true);
    assert.equal(scanRes.value.interceptors.length, 1);
    assert.equal(scanRes.value.interceptors[0].annotation, '&Перед');
    assert.equal(scanRes.value.interceptors[0].targetMethod, 'ПриЗаписи');
    assert.equal(scanRes.value.interceptors[0].methodName, 'Расш_ПриЗаписи');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('xml: epfInit and erfInit scaffold valid external objects', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-xml-epf-'));
  try {
    const epf = initExternalObject({ kind: 'epf', outputDir: dir, name: 'MyProc' });
    assert.equal(epf.ok, true);
    if (epf.ok) {
      const val = validateExternalObject(epf.value.rootXmlPath);
      assert.equal(val.ok, true);
      if (val.ok) {
        assert.equal(val.value.valid, true);
        assert.equal(val.value.kind, 'ExternalDataProcessor');
      }
    }

    const erf = initExternalObject({ kind: 'erf', outputDir: dir, name: 'MyReport' });
    assert.equal(erf.ok, true);
    if (erf.ok) {
      const val = validateExternalObject(erf.value.rootXmlPath);
      assert.equal(val.ok, true);
      if (val.ok) {
        assert.equal(val.value.valid, true);
        assert.equal(val.value.kind, 'ExternalReport');
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('xml: formInfo and formValidate cross-check handlers in Module.bsl', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-xml-form-'));
  try {
    mkdirSync(join(dir, 'Ext', 'Form'), { recursive: true });
    writeFileSync(
      join(dir, 'Ext', 'Form.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>
<Form xmlns="http://v8.1c.ru/8.3/xcf/logform" version="2.17">
  <Events><Event name="OnOpen">ПриОткрытии</Event></Events>
  <Commands><Command name="Выполнить"><Action>ВыполнитьКоманду</Action></Command></Commands>
  <ChildItems><InputField name="Поле1"><DataPath>Объект.Наименование</DataPath></InputField></ChildItems>
</Form>`,
      'utf8',
    );
    writeFileSync(
      join(dir, 'Ext', 'Form', 'Module.bsl'),
      '&НаКлиенте\nПроцедура ПриОткрытии(Отказ)\nКонецПроцедуры\n',
      'utf8',
    );
    const info = formInfo(dir);
    assert.equal(info.ok, true);
    if (!info.ok) return;
    assert.equal(info.value.elementCount, 1);
    assert.equal(info.value.commands.length, 1);

    const val = formValidate(dir);
    assert.equal(val.ok, true);
    if (!val.ok) return;
    assert.equal(val.value.valid, false);
    assert.equal(val.value.checkedHandlers, 2);
    assert.ok(val.value.issues.some((i) => i.includes('ВыполнитьКоманду')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
