---
name: 1c-testclient
description: Test and drive 1C managed forms through the platform's own TestManager → TestClient (no Vanessa Automation needed). Use to open forms, fill fields and tables, post documents, check results, or run Vanessa-style .feature files in a real 1C thin client.
---

# 1C TestManager / TestClient

You control a real 1C window: open a form, read its elements, fill, click, check the result with a query. `tc_start` opens the client and a manager connected to it; both stay open, so each later call takes fractions of a second.

The manager window («1C-Anything: менеджер тестирования») shows what it is doing: its state (waiting, running request N), the TestClient address, the current scenario and step, counters, idle time before it closes, the last error and a journal of the last 100 scenarios. «Остановить менеджер» closes the manager and leaves the client open. When the user asks what happened, they can look there.

## Quick start

1. `tc_status` — reuse a running client if there is one.
2. `tc_start` with `dbId` (or `ibConnection`) and `user`. Remember the returned `port`; later calls need only the port.
3. Find the element names: `form_info` on the form sources, or `tc_inspect` with `port` and `link`.
4. `tc_run_scenario` with `port` and `steps`. End with a check.
5. `tc_stop` with `port` when the user is finished.

```json
{
  "port": 48111,
  "steps": [
    { "action": "openLink", "link": "e1cib/list/Документ.ПоступлениеТоваров" },
    { "action": "waitForm", "title": "Поступление товаров" },
    { "action": "click", "button": "ФормаСоздать" },
    { "action": "waitForm", "title": "Поступление товаров (создание)" },
    { "action": "fillRow", "table": "Товары", "values": { "Номенклатура": "Монитор", "Количество": 2 }, "select": ["Номенклатура"] },
    { "action": "click", "button": "ФормаПровестиИЗакрыть" },
    { "action": "waitFormClosed", "title": "Поступление товаров (создание)*" },
    { "action": "assertQuery", "query": "ВЫБРАТЬ Д.Номер КАК Номер ИЗ Документ.ПоступлениеТоваров КАК Д ГДЕ Д.Проведен", "minCount": 1 }
  ]
}
```

## Choose the tool

| Task | Tool |
|------|------|
| Work step by step, explore, do what the user asks | `tc_start` → `tc_inspect` / `tc_run_scenario` with `port` → `tc_stop` |
| Run a `.feature` file once | `tc_run_feature` without `port`: starts its own client and stops it. `dryRun: true` only checks the steps |
| All actions, parameters and Gherkin phrases | `tc_steps` |
| Read data | `assertQuery` — returns the rows; faster and more reliable than reading a list on screen |
| Check a report or print form | `assertSpreadsheet`, `readSpreadsheet` |

## Rules

1. **Never guess names.** A button in a list is not always `ФормаСоздать`, a list title is not the item title, a form field does not prove a list column. Take names from the form sources, `tc_inspect`, or the error of the previous step.
2. **Trace the windows.** For every action that opens, closes or saves know which window is active next, and wait for it: `waitForm` / `waitFormClosed`. Wait for a result, not for time: `pause` is the last resort.
3. **Titles change.** An edited form gets ` *` at the end; a saved item is titled by its name instead of `(создание)`. End the title with `*` when unsure.
   Two open forms with the same title are ambiguous: `waitForm` may pick the older one. If it returns `... (создание) *` right after you pressed Create, it is a leftover: finish or close that form first.
4. **Look before you write.** Try an unfamiliar form up to the last step, read what it shows, and only then save or post. First make one object, then repeat for the rest.
5. **Prove each result separately.** A closed form does not prove posting; a message does not prove that nothing was saved. Query each fact: the object, `Проведен`, the status, the register records.
6. **Do not make a failed check optional** to get a green run. Fix the smallest cause.
7. **Know your data.** Give test objects a unique name with a common prefix, choose references by an explicit name rather than the first row, and tell the user what you created. To clean up, go in reverse order of dependencies.

## Recipes

| Situation | Steps |
|-----------|-------|
| Open from the menu | `selectCommand` with `section` and `command` by title; list them with `inspectCommands` |
| Fields in a collapsed group | `expandGroup` with `group`, then fill |
| Fields on another tab | `activatePage` with `page` |
| Enumeration or drop-down | `select` with the exact text; `byString: true` takes the first item containing it |
| Reference field | `fill` with the full name if it is unique, otherwise `select` |
| Clear a field | `fill` with `""` |
| Table row | `fillRow` with `values`; put drop-down columns in `select` too. It ends the edit itself. `addRow: false` changes the current row |
| Checkbox in the current row | `setCheckbox` with `table`; no `endEdit` afterwards |
| Related form opened by a button | `click` → `waitForm` on the new form → fill → save → `waitFormClosed` → `waitForm` on the first form |
| Test the rights of a user | `tc_start` with `user` (the one to test) and `managerUser` (an administrator, for `assertQuery`) |
| The user must type a password or answer a start window | `tc_start` with `startupDialogs: true`; ask the user to log in; then call `tc_run_scenario` with `port`, the infobase and an administrator as `user`: that starts the manager. Never ask for the password |
| Launch parameter `/C` | `tc_start` with `params` |
| Question or error window | read `dialog` in the failure, then `dialog` with `button` |

`tc_inspect` returns what can be used now: visible fields, tables, buttons, pages and collapsed groups; `omitted` counts the rest. To find an element, hidden ones too, pass `filter` with a part of its name or title. `full: true` returns everything: 100,000+ characters on a large form.

`fill` and `fillRow` leave the field and check the value the form took. The answer is that value: compare it with what you meant, a field may complete the text or find an item by code. If a handler opened another window, nothing is checked and there is no answer. `verify: false` only types.

## When a step fails

Read `details.summary.failures`: `error`, `openForms`, `messages`, `dialog`. The client stays as it was, with the form open and filled: continue from the failed step instead of starting over, or you will create a second object.

| Error | Meaning and action |
|-------|--------------------|
| `Кнопка не найден(а)` / `Поле не найден(а)` | Wrong name or wrong active form: compare `openForms`, look up the name |
| `Невидимый пользователю элемент...` | Collapsed group, another tab, or hidden by the form's logic: `expandGroup`, `activatePage`, or set the field that shows it |
| `Недоступный пользователю элемент...` | The element is disabled, or a modal window covers it: check `dialog`. For list contents use `assertQuery` |
| `Поле ... не приняло значение` | The reason follows: no such item or several match, the number or text was changed, the old value stayed. The input is cancelled, the form can be used. Dates need the full format, `05.03.2026` |
| `Неподходящее состояние элемента...` | The row edit is already finished: nothing to cancel |
| `Превышено ограничение лицензии` | Too many sessions. Client and manager take two; do not start a second client, reuse the running one |
| `TestManager did not start` | Usually the 1C security warning: ask the user to look at the 1C window and allow it, then repeat |
| `No databases configured` | No manager on this port: name the infobase (`dbId` or `ibConnection`, `user`) once |

## Limits

- **HTML pages inside a form** (`ПолеHTML`) are one element: links and inputs inside them cannot be clicked. Look in the configuration for a test hook, such as a command field shown in a test mode, or ask the user to do this step.
- `select` needs an exact value; `Наименование (Код)` items match by name only if the name is unique in the list.
- `assertField` compares the whole displayed text, formatted as on screen (`480 000,00`). Use `contains: true` for a part.
- User messages are hidden while a modal error window is open: close it with `dialog` first.
- Spreadsheets: `field` may be omitted — the first spreadsheet of the active form is used. Empty rows and columns are ignored when comparing `rows`; the check repeats until `timeoutSec`. `readSpreadsheet` returns raw text: numbers contain a no-break space.
- Clicks and field activation are retried for 5 s: a just-opened form briefly rejects input.
- After the first failed step the rest of the scenario is `skipped`; the next scenario still runs in the same client.
- Calls to one client run one after another, even from different processes.
- One `.feature` can run here and in Vanessa. Phrases marked as extensions in `tc_steps` (for example `запрос к базе ...`) exist only here.

## Requirements

- 1C thin client, a license for two sessions, and Designer access for the first run (it builds the manager data processor; the result is cached per user).
- The manager is a second 1C window. It exits with `tc_stop` or after 30 minutes without commands; the next call that names the infobase starts it again.
- A display. On a headless Linux host start `Xvfb :77` and set `DISPLAY=:77`; this also keeps windows off the user's desktop.
- The test user must not have "Защита от опасных действий": otherwise 1C shows a security warning and the start stops after 120 s. After an update of `1c-anything` 1C may ask again. Changing this setting is the infobase owner's decision — ask, do not change it yourself.

## Safety

- Steps change real data. Run them on a test infobase; ask before using any other one, and before posting, paying or deleting something the user did not ask for.
- Before stopping or restarting a client the user works in, check `openForms` for unsaved forms (` *`).
- `tc_stop` stops only clients and managers started by `1c-anything`.
- The TestClient port accepts connections from the network without a password while the client is running. Stop it when done.

The rules on window tracing, evidence for UI names, separate proofs and cleanup are adapted from [Vanessa_for_AI](https://github.com/andrejkaxz/Vanessa_for_AI) by @andrejkaxz, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); shortened and changed for a live TestClient.
