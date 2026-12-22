---
name: 1c-testclient
description: Test and drive 1C managed forms through the platform's own TestManager → TestClient (no Vanessa Automation needed). Use to open forms, fill fields and tables, post documents, check results, or run Vanessa-style .feature files in a real 1C thin client.
---

# 1C TestManager / TestClient

`1c-anything` ships its own manager data processor (`runtime/test-manager`). It is built into an EPF on first use and cached per user.

## Choose the tool

| Task | Tool |
|------|------|
| Run a `.feature` file | `tc_run_feature` (`dryRun: true` only checks that every step is supported) |
| Run JSON steps | `tc_run_scenario` |
| Explore an unknown form | `tc_start` → `tc_inspect` (`link`, `title`) → `tc_run_scenario` with `startClient: false` → `tc_stop` |
| Navigate sections and commands | `selectCommand` (`section`, `command` by title); list them with `inspectCommands` |
| Check a report or print form | `assertSpreadsheet` (`rows`, `contains`, or `cell` + `expected`; `wildcard: true` for `*`), `readSpreadsheet` |
| See actions and phrases | `tc_steps` |
| See what is running | `tc_status` |

By default a run starts its own TestClient and stops it afterwards. Attached runs (`startClient: false`) leave the client and its open forms as they are, so work can continue in the next call.

## Workflow

1. Get real element names: `form_info` on the sources or `tc_inspect` on the live form. Never guess names.
2. Write steps. After every action that opens or closes a window add `waitForm` / `waitFormClosed`.
3. End with a check: `assertField`, `assertTable`, `assertQuery` or `assertMessage`. A run without checks proves only that nothing crashed.
4. On failure read `details.summary.failures`: `error`, `openForms`, `messages`, `dialog` (text of the modal window covering the form).

```json
{
  "dbId": "dev",
  "steps": [
    { "action": "openLink", "link": "e1cib/list/Документ.ПоступлениеТоваров" },
    { "action": "waitForm", "title": "Поступление товаров" },
    { "action": "click", "button": "ФормаСоздать" },
    { "action": "waitForm", "title": "Поступление товаров (создание)" },
    { "action": "fillRow", "table": "Товары", "values": { "Номенклатура": "Монитор", "Количество": 2 }, "select": ["Номенклатура"] },
    { "action": "click", "button": "ФормаПровестиИЗакрыть" },
    { "action": "waitFormClosed", "title": "Поступление товаров (создание)" }
  ]
}
```

## Behaviour to know

- One `.feature` can run in both engines: `examples/testclient/reports.feature` passes in `tc_run_feature` and in Vanessa. Phrases marked as extensions in `tc_steps` (for example `запрос к базе ...`) exist only here.
- In tables with reference values prefer `я выбираю по строке` (first item containing the text) — it is a Vanessa phrase too.
- `select` needs an exact value; `Наименование (Код)` items match by name only if the name is unique in the list.
- `assertField` compares the whole displayed text, formatted as on screen (`480 000,00`). Use `contains: true` for a part.
- User messages are hidden while a modal error window is open: close it with `dialog` first.
- Spreadsheets: `field` may be omitted — the first spreadsheet of the active form is used (print forms opened with `Показать()`). Empty rows and columns are ignored when comparing `rows`; the check repeats until `timeoutSec` so background generation is fine. `readSpreadsheet` returns raw text: numbers contain a no-break space.
- Clicks and field activation are retried for 5 s: a just-opened form briefly rejects input.
- After the first failed step the rest of the scenario is `skipped`; the next scenario still runs in the same client.

## Requirements

- 1C thin client, a license for two sessions, and Designer access for the first run (it builds the EPF).
- A display. On a headless Linux host start `Xvfb :77` and set `DISPLAY=:77`; this also keeps windows off the user's desktop.
- The test user must not have "Защита от опасных действий": otherwise 1C shows a security warning and the run stops after 60 s with an explanation. Changing this setting is the infobase owner's decision — ask, do not change it yourself.

## Safety

- Steps change real data. Run them on a test infobase; ask before using any other one.
- `tc_stop` stops only clients started by `1c-anything`.
- The TestClient port accepts connections from the network without a password while the client is running. Stop it when done.
