---
name: 1c-standards
description: Follow the 1C development standards (v8std / its.1c.ru std*) when writing, changing or reviewing 1C code, queries, forms and metadata. Use before any change to .bsl modules, query texts, forms, roles or metadata objects, and when explaining an ACC / EDT / BSLLS diagnostic.
---

# 1C development standards

All 1C code you write or change must follow the 1C development standards. The texts of all 321 standards
(1578 clauses) and the ACC / EDT / BSLLS diagnostics are bundled. They work offline, without 1C or the
internet.

`RULES.md` next to this file is the short set of rules that apply to almost every change. Read it once per
task, before you write code.

## Tools

| Tool | Use it for |
| --- | --- |
| `standards_search` | Find standards by keywords, a method name (`НачатьТранзакцию`), a standard number or a diagnostic code. `family: "std"` searches only the standards. |
| `standards_get` | Read a whole standard (`std783`) or one clause (`std783:1.3`) with its examples. |
| `standards_catalog` | Table of contents; filter by section or title (`"запрос"`, `"Оформление модулей"`, `"форм"`). |
| `standards_get_diagnostic` | Explain an ACC / EDT / BSLLS code; ACC results include the texts of the clauses they check. |
| `standards_sources` | Versions and licences of the bundled data. |

CLI: `1ca standards search|std|catalog|get|rules`. Linter: `bsl_lint` / `1ca bsl lint` (skill `1c-bsl-lint`).

## Workflow

1. **Before writing code.** Read `RULES.md`. Then, for each kind of change in the task, find the standards
   for it (table below, or `standards_search` with the subject in Russian). Read the clauses you will rely
   on with `standards_get`: examples marked **Неправильно** / **Правильно** show the exact form expected.
2. **While writing.** Write new code so that it already complies: module areas, names, comments for exported
   methods, query layout, the transaction pattern, `ОбменДанными.Загрузка`, client/server split.
3. **After writing, check yourself.** Go through every changed method against `RULES.md` and the clauses you
   looked up. Then run the linter: `bsl_lint` with `files` set to the changed modules (skill `1c-bsl-lint`;
   its findings carry the clauses they check). Fix what doesn't comply before you report. If the base is at
   hand, `db_syntax_check` too; explain ACC findings with `standards_get_diagnostic`.
4. **In the report.** For non-obvious decisions, cite the standard (`std783:1.3`). Name every deliberate
   deviation and why (for example: the existing module's style, or a platform limitation).

## Which standards to look up

| Task | Standards |
| --- | --- |
| Any module code | std456 (module texts), std455 (structure, area templates), std454 / std647 / std640 (names, parameters), std453 (comments) |
| Query | std437 (layout), std436 (queries in a loop), std655 / std656 / std657 / std658 / std654 (performance), std412 (order), std777 (temporary tables) |
| Writing data, posting | std783 (transactions), std460 / std648 (locks), std450 / std603 (document posting), std792 (register writes) |
| Object event handlers | std773 (`ОбменДанными.Загрузка`), std464, std465, std752, std463, std396, std686 (`Отказ`) |
| Exceptions, logging | std499, std790, std498 |
| Managed form | std630 (form modules), std487 / std636 (server calls), std703 (no modal windows), std404 / std741 / std742 (opening forms), std642 / std755 (long operations), std400 / std418 (messages) |
| Common module | std469 (context, names, postfixes), std679 (server call flag), std724 (reusable values) |
| New metadata object | std550 (names), std474 (name, synonym, comment), std432 (string attributes), std728 (composite types), std478 (fill check) |
| Roles and rights | std689, std532, std485 (privileged mode), std737, std415 (`РАЗРЕШЕННЫЕ`) |
| Security | std678, std669, std770 / std801 (`Выполнить`/`Вычислить`), std740 (passwords), std774 |
| User-facing texts | std761, std764, std763 |
| Report or print form | std548 (print forms), std407 (report parameters in DCS), std762 |

For anything not listed, call `standards_catalog` with a part of the topic name.

## Rules of judgment

- **Existing code.** Write new code to the standards. In an existing module, keep changes local: don't
  reformat or rename code outside the task. If nearby code breaks a standard, mention it; don't fix it
  silently.
- **Typical configurations under vendor support.** Change them through an extension (`cfe_*`), and follow the
  standards inside the extension too.
- **Changing an existing mechanism** (an interceptor, an event handler or subscription, posting, rights,
  exchanges, or a data processor that rewrites objects) always needs an impact analysis first. If the change
  affects the vendor configuration beyond the task, warn the user and wait for approval before you change
  anything. Report it in a section «Влияние на типовую». The steps are in `RULES.md`, section «Изменение
  существующих механизмов».
- **Deprecated standards** (`deprecated: true`, marked "Устаревший стандарт") don't apply to new code. Search
  ranks them lower and the catalog hides them.
- **"В стандарте не указано"** blocks are v8std commentary, not part of the standard. Treat them as
  recommendations.
- **Conflicts.** Project rules (AGENTS.md / CLAUDE.md, the team's style guide) take precedence. Otherwise
  follow the standard and say so.
- The index is a practical restatement of the 1C standards. When the exact wording matters (a dispute, a
  certification), open the original via the `its` link of the standard.
