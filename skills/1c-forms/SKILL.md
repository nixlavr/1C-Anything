---
name: 1c-forms
description: Create or change 1C managed forms (Form.xml + form module) in the typical 1C style (типовой стиль, as in the vendor configurations; derived from УНФ), the default form style — layout of document, catalog item, list, choice, data processor and dialog forms, element properties, names, style items, module areas and БСП/УНФ hooks. Use before adding or editing a form, form elements, form commands or a form module, and when reviewing forms ("сделай форму", "добавь поле на форму", "переделай форму", "форма в типовом стиле").
---

# Managed forms in the typical 1C style

The default style for every form you create or change is the typical style (типовой стиль): the way 1C
builds forms in its vendor configurations. The full guide is in `TYPICAL-STYLE.md` next to this file, in
Russian. It was derived from the 1814 own forms of the vendor configuration Управление нашей фирмой (УНФ);
library forms (БСП, ЭДО, ГосИС, ЗУП) were left out. Read the guide sections for the kind of form before you
write anything.

| Form | Guide section |
| --- | --- |
| Any form: groups, fields, check boxes, labels, buttons, style items, element and handler names | 1 |
| Document form: `Шапка` (two columns) → `Страницы` (tabular sections, «Дополнительно» last) → `Подвал` (comment, totals) | 2 |
| Catalog item form | 3 |
| List form (right filter panel), choice form, catalog list | 4 |
| Data processor, wizard, dialog, report | 5 |
| Form module: areas, `ПриСозданииНаСервере`, `Подключаемый_*` handlers | 6 |
| Changing a vendor form through an extension | 7 |
| Checks before you report | 8 |

## Order of precedence

1. The project's own rules (AGENTS.md, team conventions).
2. **Existing form:** keep its structure and extend it in the same way. Don't rebuild a form you weren't asked
   to redesign.
3. **New form:** follow `TYPICAL-STYLE.md`.
4. **Configuration not based on УНФ:** keep the layout, properties and names. Call УНФ modules
   (`РаботаСОтборами`, `ПечатьДокументовУНФ`, `ОтчетыУНФ`, …) only after checking they exist in
   `CommonModules`.
5. **Vendor configuration under support:** change the form through an extension, after the impact analysis in
   `skills/1c-standards/RULES.md` («Изменение существующих механизмов»).

## The rules you will use most

- Groups are invisible containers: `Representation=None`, `ShowTitle=false`. A frame or title only for a block
  the user must see as one. Secondary settings go into `Collapsible` groups, collapsed.
- Field titles come from metadata. In the header, set the width with `AutoMaxWidth=false` + `MaxWidth`; in
  tables, with `Width`. Check boxes: `TitleLocation=Right`.
- Colours and fonts only through style items (`ToolTipBackColor`, `ИтогиФонГруппы`, `ПоясняющийТекст`,
  `ТекстВторостепеннойНадписи`, …), never literal colours.
- Names: a field is named after its attribute (`Контрагент`). Tabular section columns carry the table prefix
  (`ЗапасыКоличество`). Handlers are `<Element><EventInRussian>` (`ДатаПриИзменении`). No `Группа1`.
- Documents: `AutoTime=CurrentOrLast`, `UsePostingMode=Auto`, `RepostOnWrite=true`. `ГруппаНомерДата` sits at
  the top of the right column. The `Комментарий` field and the `Итоги` block go in the footer.
- Module areas follow std455, and `ОбработчикиБиблиотек` comes last. With attachable commands you need the
  `Подключаемый_ВыполнитьКоманду` / `Подключаемый_ПродолжитьВыполнениеКомандыНаСервере` /
  `Подключаемый_ОбновитьКоманды` handlers.

## Tools

- `form_info` reads a form's elements, attributes, commands and events.
- `form_validate` cross-checks `Form.xml` with the handlers in `Module.bsl`.
- `meta_info` shows the object's attributes and tabular sections, to name fields after them.
- `bsl_lint` checks the form module (skill `1c-bsl-lint`).
- `tc_run_scenario` / `web_shot` let you look at the form in a running client.
- The exact XML format of `Form.xml` is in `docs/specs/1c-form-spec.md`.
- Form code also follows the 1C development standards: skill `1c-standards`.
