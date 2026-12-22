---
title: Примеры
description: Готовые сценарии работы с 1C-Anything: что сказать агенту, какие инструменты он вызовет, как сделать то же самое из терминала.
---

Каждый пример состоит из запроса агенту, инструментов, которые он вызовет, и тех же действий из терминала.

## Добавить реквизит и проверить в базе

> «Добавь в документ ЗаказКлиента реквизит „Приоритет“ типа Число(1,0), выведи на форму, загрузи в dev и проверь, что заказ записывается.»

<div class="table-wrap">
<table>
<thead><tr><th>Шаг</th><th>Инструмент</th><th>Зачем</th></tr></thead>
<tbody>
<tr><td class="num">1</td><td><span class="tool-name">meta_info</span>, <span class="tool-name">form_info</span></td><td>увидеть реквизиты и форму документа</td></tr>
<tr><td class="num">2</td><td>правка XML</td><td>реквизит в <code>Documents/ЗаказКлиента.xml</code>, поле в <code>Form.xml</code></td></tr>
<tr><td class="num">3</td><td><span class="tool-name">meta_validate</span>, <span class="tool-name">form_validate</span></td><td>проверить XML до загрузки</td></tr>
<tr class="current"><td class="num">4</td><td><span class="tool-name">db_load_xml</span> + <code>backupTo</code></td><td>загрузить с копией текущей конфигурации</td></tr>
<tr><td class="num">5</td><td><span class="tool-name">db_update</span></td><td>обновить конфигурацию базы данных</td></tr>
<tr><td class="num">6</td><td><span class="tool-name">tc_run_scenario</span></td><td>создать заказ, заполнить «Приоритет», записать, проверить запросом</td></tr>
</tbody>
</table>
</div>

```bash
1ca xml meta-info ./src/cf/Documents/ЗаказКлиента.xml
1ca xml meta-validate ./src/cf/Documents/ЗаказКлиента.xml
1ca call db_load_xml --input '{"dbId":"dev","inputDir":"./src/cf","partial":true,"backupTo":"./backup/before.cf"}'
1ca db update --db dev
```

## Регрессия перед релизом

> «Прогони все сценарии из features/ на тестовой базе и покажи упавшие шаги.»

```bash
1ca tc run ./features/receipt.feature --db test --dry-run   # все фразы поддержаны?
1ca tc run ./features/receipt.feature --db test
```

Для упавшего шага отчёт содержит ошибку, открытые формы, сообщения пользователю и текст модального окна. Агент читает это и чинит код или сценарий, без снимков экрана.

## Проверить отчёт и печатную форму

> «Сформируй отчёт „Остатки товаров“ и проверь, что у монитора остаток 1 234,50.»

```gherkin
Сценарий: Остатки
	Дано Я открыл новый сеанс TestClient или подключил уже существующий
	Дано в командном интерфейсе я выбираю "Закупки" "Остатки товаров"
	И я нажимаю на кнопку с именем "Сформировать"
	Тогда табличный документ "Результат" равен по шаблону:
		| 'Товар'   | 'Остаток'  |
		| 'Монитор' | '1 234,50' |
```

## Поставить расширение в другую базу

> «Выгрузи расширение Доработки из dev и поставь в test, сначала сделай копию.»

```json db_dump_cf
{ "dbId": "dev", "extension": "Доработки", "outputPath": "./dist/Доработки.cfe" }
```

```json db_load_cf
{ "dbId": "test", "inputPath": "./dist/Доработки.cfe", "extension": "Доработки", "updateDb": true, "backupTo": "./backup/test-Доработки.cfe" }
```

```json db_ext_check
{ "dbId": "test", "extension": "Доработки" }
```

## Ревью кода по стандартам

> «Проверь общий модуль Продажи по стандартам и линтером, исправь ошибки.»

```bash
1ca bsl lint ./src/cf --files CommonModules/Продажи --min-severity Warning
1ca standards std std686:1          # пункт из находки
```

MCP-промпт `1c_review_standards` задаёт агенту порядок аудита. Ответ содержит находки по пунктам стандартов, исправления и то, что осталось с причиной.

## Заполнить данные через веб-клиент

> «Заведи в dev трёх контрагентов из этого списка через интерфейс.»

```json web_form_action
{
  "session": "dev",
  "link": "Справочник.Контрагенты",
  "click": "Создать",
  "fields": { "Наименование": "ТОО «Арна Логистик»", "ИНН": "123456789012" }
}
```

Агент проверяет `fields` и `errors` в ответе, нажимает «Записать и закрыть» и повторяет для следующей строки. В конце снимает `web_shot` списка как доказательство.

## Файлы в репозитории

- [`examples/testclient/goods-receipt.feature`]({{repo}}/blob/main/examples/testclient/goods-receipt.feature) — номенклатура и поступление, со структурой сценария и проверкой запросом;
- [`examples/testclient/reports.feature`]({{repo}}/blob/main/examples/testclient/reports.feature) — командный интерфейс, отчёт, печатная форма; работает и в Vanessa;
- [`.v8-project.example.json`]({{repo}}/blob/main/.v8-project.example.json) — описание баз проекта.
