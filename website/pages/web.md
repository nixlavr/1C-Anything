---
title: Живая база
description: Работа агента в живой базе 1С через веб-клиент: разделы и команды, заполнение форм, чтение таблиц и отчётов, снимки экрана, автономные сценарии.
---

Агент открывает базу в браузере, как пользователь, только быстрее. Движок на Playwright (`runtime/web-engine`) знает устройство веб-клиента 1С. Он находит поля по подписям, выбирает значения из справочников, читает таблицы и отчёты в виде данных и закрывает модальные окна. Браузер берётся системный: Chromium или Chrome.

## Интерактивная сессия

Сессия живёт между вызовами, поэтому агент может смотреть на форму, думать и продолжать. Сессий может быть несколько, каждая под своим именем.

```bash
1ca web start http://localhost:8081/dev --session orders
1ca web status --session orders
1ca call web_form_action --input '{"session":"orders","section":"Продажи","command":"Заказы клиентов","click":"Создать","fields":{"Клиент":"Альфа"}}'
1ca web shot ./evidence/order.png --session orders
1ca web stop --session orders
```

`web_form_action` за один вызов переходит в раздел или по ссылке, нажимает кнопку, заполняет поля и возвращает состояние формы: поля со значениями, кнопки, вкладки, таблицу, открытые окна и ошибки.

```json Состояние формы (сокращено)
{
  "form": 1,
  "formCount": 2,
  "modal": false,
  "fields": [
    { "name": "Клиент", "value": "Альфа", "actions": ["select", "clear", "open"] },
    { "name": "Склад", "value": "", "required": true }
  ],
  "buttons": ["Провести и закрыть", "Записать", "Создать на основании"],
  "table": { "name": "Товары", "columns": ["Номенклатура", "Количество", "Цена", "Сумма"], "rowCount": 0 }
}
```

`required: true` — обязательное поле ещё пусто. `errorModal` и `confirmation` сообщают, что 1С показала ошибку или вопрос «Да/Нет».

## Скрипт на JavaScript

Для сложных действий есть `web_exec`: фрагмент JavaScript выполняется в открытой сессии. `web_run` выполняет целый файл автономно, от входа до выхода. В скрипте доступны функции движка:

| Функция | Что делает |
|---|---|
| `navigateSection`, `openCommand`, `navigateLink` | раздел, команда панели функций, ссылка на метаданные |
| `getFormState`, `readTable`, `readSpreadsheet` | структура формы, строки таблицы, результат отчёта |
| `fillFields`, `selectValue`, `fillTableRow` | поля всех видов, выбор из справочника, строка табличной части |
| `clickElement`, `closeForm`, `filterList` | кнопка, ссылка или ячейка; закрытие формы; отбор списка |
| `openFile` | открыть внешнюю обработку или отчёт |

```text compare-stocks.js
await navigateSection('Склад и доставка');
await openCommand('Отчеты по складу');
await clickElement('Остатки и доступность товаров', { dblclick: true });

await fillFields({ 'Склад': 'Западный склад' });
await clickElement('Сформировать');
await wait(5);
const report = await readSpreadsheet();
console.log('Строк:', report.data?.length, '| Доступно:', report.totals?.['Доступно']);

await closeForm({ save: false });
```

```bash
1ca web run http://localhost:8081/erp ./compare-stocks.js
```

Полное API — в [руководстве по веб-тестам]({{repo}}/blob/main/docs/specs/web-test-guide.md).

## Когда что брать

| Задача | Инструмент |
|---|---|
| Посмотреть форму, заполнить и сохранить объект | `web_form_action` |
| Повторяемый регрессионный сценарий | `.feature` через `tc_run_feature` — см. [Тестирование](testing.html) |
| Отчёт: сформировать и сравнить цифры | `web_exec` с `readSpreadsheet` |
| Доказательство для отчёта агента | `web_shot` |
| Проверить расширение после загрузки | `db_ext_check`, затем `web_form_action` на изменённой форме |

<div class="banner info">{{icon:info}}<p>Пароль не обязательно хранить открытым текстом. Передайте ссылку <code>secret://env/ИМЯ</code>, и движок прочитает переменную окружения. Её выставляет пользователь, а не агент. Свой провайдер (менеджер паролей) настраивается в пользовательском конфиге, секрет не попадает в журналы.</p></div>
