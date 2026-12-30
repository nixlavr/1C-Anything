<h1 align="center">
  <a href="https://nixlavr.github.io/1C-Anything/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="website/assets/brand/logo-dark.webp">
      <img src="website/assets/brand/logo-light.webp" alt="1C-Anything" width="250" height="320">
    </picture>
  </a>
</h1>

<p align="center"><b>Ваш ИИ-агент работает с 1С. Как разработчик, а не как чат.</b></p>

<p align="center">
  <a href="https://nixlavr.github.io/1C-Anything/"><img alt="Сайт" src="https://img.shields.io/badge/сайт-документация-f4b400?labelColor=151a21"></a>
  <a href="https://www.npmjs.com/package/1c-anything"><img alt="Пакет npm" src="https://img.shields.io/npm/v/1c-anything?color=f4b400&labelColor=151a21"></a>
  <a href="https://nodejs.org/"><img alt="Node.js 22 или новее" src="https://img.shields.io/badge/Node.js-%E2%89%A5%2022-00bfd0?labelColor=151a21"></a>
  <a href="LICENSE"><img alt="Лицензия GPL-3.0-or-later" src="https://img.shields.io/badge/лицензия-GPL--3.0-00bfd0?labelColor=151a21"></a>
  <a href="https://github.com/nixlavr/1C-Anything/actions/workflows/pages.yml"><img alt="Сборка сайта" src="https://github.com/nixlavr/1C-Anything/actions/workflows/pages.yml/badge.svg"></a>
</p>

<p align="center">
  <a href="https://nixlavr.github.io/1C-Anything/install.html">Установка</a> ·
  <a href="https://nixlavr.github.io/1C-Anything/tools.html">Инструменты</a> ·
  <a href="https://nixlavr.github.io/1C-Anything/testing.html">Тестирование</a> ·
  <a href="https://nixlavr.github.io/1C-Anything/standards.html">Стандарты</a> ·
  <a href="https://nixlavr.github.io/1C-Anything/examples.html">Примеры</a>
</p>

Единый AI-инструментарий на **Node.js / TypeScript** для работы с **1С:Предприятие 8.3**:
разработка, анализ/генерация/валидация XML, операции с информационными базами, работа в живой базе через веб-клиент и Vanessa Automation (открытие форм, заполнение данных, тестирование), а также локальный поиск по стандартам и диагностикам v8std/ACC/BSLLS.

Проект объединяет идеи и возможности:
- [**cc-1c-skills**](https://github.com/Nikolay-Shirokov/cc-1c-skills) — Playwright-движок автоматизации веб-клиента (`runtime/web-engine/`), XML-спецификации (`docs/specs/`), хуки (`hooks/`), формат `.v8-project.json` и Agent Skills.
- [**vanessa-runner**](https://github.com/vanessa-opensource/vanessa-runner) — единые операции с ИБ/конфигурацией/расширениями/EPF, поддержка `autumn-properties.json` и `VRUNNER_*`, HTTP MCP-клиент для Vanessa Automation.
- [**vanessa-automation**](https://github.com/Pr-Mex/vanessa-automation) — мост ко всем 44 живым MCP-инструментам (формы, таблицы, диалоги, TestClient, логи), работа с Gherkin `.feature`.
- [**v8std**](https://github.com/zeegin/v8std) — тексты всех стандартов разработки 1С (321 стандарт, 1578 пунктов, `std.json`), офлайн-индекс диагностик АПК (`acc-diagnostics.json`) и источников (`diagnostic-sources.json`).

## Быстрый старт

Скопируйте в своего ИИ-агента (Claude Code, Codex / ChatGPT, Cursor, Gemini CLI, Antigravity, Grok Build, OpenCode, VS Code, GitHub Copilot CLI, Qwen Code, Kimi Code, Kiro, Factory Droid, Windsurf / Devin), открытого в папке проекта 1С:

> Установи 1C-Anything и подключи его к этому агенту через `npx 1c-anything@latest setup` — вместе с навыками и BSL Language Server. Покажи мне план установки на согласование, затем проверь установку.

Или сами, в терминале:

```bash
npx 1c-anything@latest setup              # план → подтверждение → установка → проверка
npx 1c-anything@latest setup --dry-run    # только план
npx 1c-anything@latest setup --verify     # проверить готовую установку
npx 1c-anything@latest setup --global --v8path "C:\Program Files\1cv8\8.3.27.2342"   # для всех проектов, с платформой
```

`setup` регистрирует MCP-сервер в конфиге агента (прежний файл сохраняется как `.bak`), ставит навыки и BSL Language Server, затем проверяет: сервер отвечает со всеми инструментами, навыки на месте, линтер запускается, платформа 1С найдена. Без терминала (когда его запускает агент) команда только печатает план и ничего не меняет до повторного запуска с `--yes`. Флаги: `--agent <агент>` (`claude`, `codex` или `chatgpt`, `cursor`, `gemini`, `antigravity`, `grok`, `opencode`, `vscode`, `copilot`, `qwen`, `kimi`, `kiro`, `droid`, `windsurf`; `claude-desktop` — чаты приложения Claude), `--global` (пользовательский конфиг агента — для всех проектов), `--v8path <путь>` (платформа 1С, передаётся MCP-серверу как `V8PATH`; в терминале спрашивается, если платформа не найдена), `--no-skills`, `--no-bsl`, `--project-dir`, `--json`.

### Из исходников

```bash
git clone https://github.com/nixlavr/1C-Anything && cd 1C-Anything
npm ci && npm run build && npm link
cd /path/to/1c-project && 1ca setup
```

Настройки агента, которые `setup` не касаются, сохраняются: в `config.toml` Codex и Grok меняется только таблица `[mcp_servers.1c-anything]`, комментарии и остальные разделы остаются как были.

### Навыки отдельно

```bash
1ca skills list
1ca skills install codex --project-dir /path/to/1c-project
1ca skills uninstall codex --project-dir /path/to/1c-project
```

### Запуск MCP-сервера вручную

```json
{
  "mcpServers": {
    "1c-anything": {
      "command": "node",
      "args": ["/path/to/1C-Anything/bin/1ca.mjs", "mcp"]
    }
  }
}
```

## Группы инструментов (67 инструментов MCP / CLI)

| Группа | Инструменты | Описание |
|--------|-------------|----------|
| **platform** (18) | `env_doctor`, `config_info`, `db_list`, `db_create`, `db_dump_cf`, `db_load_cf`, `db_dump_xml`, `db_load_xml`, `db_dump_dt`, `db_load_dt`, `db_ext_list`, `db_ext_check`, `db_ext_delete`, `db_update`, `db_syntax_check`, `db_run`, `epf_build`, `epf_dump` | Автопоиск `1cv8`/`1cv8c`/`ibcmd`/`oscript`/`chromium`, работа с `.v8-project.json` и `autumn-properties.json`; `.cf` / `.cfe` / `.dt` / XML с резервной копией перед загрузкой (`backupTo`); расширения в базе: список, проверка, удаление |
| **bsl** (4) | `bsl_install`, `bsl_status`, `bsl_lint`, `bsl_format` | BSL Language Server из официального релиза GitHub (сверка sha256, своя Java внутри) как линтер и форматтер; находки привязаны к пунктам стандартов |
| **xml** (17) | `xml_validate`, `cf_info`, `cf_init`, `cf_validate`, `cfe_init`, `cfe_scan`, `epf_init`, `erf_init`, `epf_validate`, `meta_types`, `meta_info`, `meta_validate`, `form_info`, `form_validate`, `role_info`, `skd_info`, `subsystem_info` | Чистый Node.js парсинг, генерация (UTF-8 BOM + CRLF) и валидация XML 1С без Python/PowerShell |
| **web** (8) | `web_start`, `web_status`, `web_sessions`, `web_stop`, `web_shot`, `web_exec`, `web_run`, `web_form_action` | Автоматизация веб-клиента 1С через Playwright (открытие форм, заполнение полей, клики, таблицы, скриншоты, параллельные сессии) |
| **vanessa** (8) | `va_list_tools`, `va_start`, `va_status`, `va_run_feature`, `va_stop`, `va_call_tool`, `gherkin_parse`, `gherkin_generate` | Мост к живому MCP-серверу Vanessa Automation (`/TESTMANAGER`, 44 инструмента), парсер и генератор Gherkin `.feature` |
| **testclient** (7) | `tc_run_feature`, `tc_run_scenario`, `tc_inspect`, `tc_start`, `tc_status`, `tc_stop`, `tc_steps` | Тестирование форм штатными средствами платформы: менеджер тестирования управляет клиентом тестирования. Vanessa Automation не требуется |
| **standards** (5) | `standards_search`, `standards_get`, `standards_catalog`, `standards_get_diagnostic`, `standards_sources` | Тексты стандартов 1С по пунктам, поиск, оглавление; диагностики АПК / BSLLS / EDT со ссылками на пункты |

### MCP Prompts
- `1c_develop_feature` — сквозной сценарий разработки, валидации, загрузки и проверки доработки.
- `1c_test_in_web` — тестирование сценария в веб-клиенте 1С со скриншотом-доказательством.
- `1c_coding_standards` — ключевые правила стандартов и порядок работы с ними (подключайте в начале задачи).
- `1c_review_standards` — аудит конфигурации/расширения по стандартам v8std/АПК.

## CLI примеры

```bash
1ca tools
1ca doctor
1ca standards search "запрос в цикле"
1ca standards std std783:1.3
1ca xml cf-init ./build/cfg MyApp
1ca xml form-validate ./src/Catalogs/Items/Forms/ItemForm
1ca va parse ./features/login.feature
1ca tc run ./examples/testclient/goods-receipt.feature --db dev
1ca web start http://localhost:8081/dev --session=dev
1ca call web_form_action --input '{"session":"dev","link":"Справочник.Номенклатура","click":"Создать"}'
```

## Линтер: BSL Language Server

```bash
1ca bsl install                       # последний стабильный релиз с GitHub, sha256 сверяется, Java не нужна
1ca bsl lint ./src --files CommonModules/Общий --min-severity Warning
1ca bsl format ./src/CommonModules/Общий/Ext/Module.bsl
```

Ставится в `~/.cache/1c-anything/bsl-ls/<версия>`; `BSL_LS_PATH` указывает на свою копию. Каждая находка содержит пункты стандартов, которые она проверяет (`UsingCancelParameter` → `std686:1`). Настройки диагностик берутся из `.bsl-language-server.json` рядом с исходниками. Порядок работы для агента: навык `1c-bsl-lint`.

## Файлы конфигурации, расширений и баз (.cf / .cfe / .dt)

Навык `1c-cf-cfe-dt`: какой формат для чего, порядок разработки и поставки расширения, резервные копии перед загрузкой (`backupTo` у `db_load_cf` / `db_load_xml` / `db_load_dt`), подтверждение перед загрузкой `.dt`, проверка расширений (`db_ext_check`: применимость и синтаксис модулей).

## Стандарты разработки: как заставить агента их соблюдать

Тексты стандартов лежат в `data/standards/std.json`: 321 стандарт, 1578 пунктов, с примерами «Правильно/Неправильно» и ссылками на диагностики. Взяты из [v8std](https://github.com/zeegin/v8std), лицензия CC0. Источники инструкции для агента:

- **Навык `1c-standards`** (`skills/1c-standards/SKILL.md` + `RULES.md`): когда и какие стандарты смотреть, как проверять себя и что писать в отчёте; `RULES.md` — краткий свод ключевых правил со ссылками на пункты. Ставится вместе с остальными навыками (`1ca setup --agent <агент> --with-skills`).
- **MCP**: сервер в `instructions` требует следовать стандартам; промпт `1c_coding_standards` отдаёт свод правил целиком.
- **AGENTS.md / CLAUDE.md 1С-проекта** — для агентов без навыков:
  ```bash
  1ca standards agents-md ./my-1c-project/AGENTS.md   # добавит или обновит блок, свой текст файла сохранится
  1ca standards agents-md                             # только напечатать блок
  ```
- **Хук `standards-reminder`** (Claude Code): перед первой правкой `.bsl` в сессии напоминает ключевые правила; выключается через `"standardsReminder": "off"` в `.v8-project.json`.

Обновление текстов из свежего v8std: `npm run import:v8std` (по умолчанию из `revence/v8std`).

## Формы в типовом стиле

По умолчанию агент создаёт и меняет управляемые формы в типовом стиле, как их делает «1С» в типовых конфигурациях. Правила описаны в навыке `1c-forms` (`skills/1c-forms/TYPICAL-STYLE.md`). Образцом послужили 1814 собственных форм типовой «Управление нашей фирмой» 3.0.9.3. Что в них есть:

- раскладка форм документа, элемента справочника, списка с правой панелью отборов, формы выбора, обработки и диалога;
- свойства групп и полей, ширины, элементы стиля вместо литеральных цветов;
- имена элементов и обработчиков;
- области модуля и обработчики `Подключаемый_*`;
- доработка формы расширением и проверка перед сдачей.

Где руководство доступно агенту:
- навык `1c-forms`;
- MCP-промпт `1c_form_style`;
- `1ca standards forms` (напечатать руководство);
- ссылка в `RULES.md`, а значит и в блоке AGENTS.md.

Существующая форма сохраняет своё устройство. Правила проекта важнее руководства. Пересчитать статистику для другой конфигурации: `node scripts/forms-survey.mjs <выгрузка> out.json`.

## Тестирование через менеджер и клиент тестирования

Собственная обработка `runtime/test-manager` запускается в режиме `/TESTMANAGER` и управляет тонким клиентом `/TESTCLIENT`: открывает формы, заполняет поля и таблицы, проводит документы, проверяет значения, таблицы, сообщения и данные запросом. Обработка собирается автоматически при первом запуске.

```bash
1ca tc steps                                         # действия и поддерживаемые фразы
1ca tc run ./my.feature --dry-run                    # проверить шаги без запуска 1С
1ca tc run ./my.feature --db dev                     # выполнить

1ca tc start --db dev                                # пошаговая работа с одним клиентом
1ca tc inspect --db dev --link e1cib/list/Справочник.Номенклатура
1ca tc run ./my.feature --port 48111
1ca tc stop 48111
```

`tc start` открывает клиент и подключённый к нему менеджер тестирования. Оба остаются открытыми, поэтому следующие команды идут за доли секунды, а не ждут нового запуска 1С. Менеджер закрывается по `tc stop` или через 30 минут без команд.

`tc start` принимает параметр запуска (`--params`), отдельного пользователя для менеджера (`--manager-user`) и показывает окна входа и смены пароля (`--startup-dialogs`). После ввода значение сверяется с тем, что приняла форма: непринятое значение — ошибка шага.

Есть командный интерфейс (разделы и команды), проверка отчётов и печатных форм (табличные документы: целиком, по значениям, по ячейке, с шаблоном `*`).

Один `.feature` можно запускать и здесь, и в Vanessa: `examples/testclient/reports.feature` проверен в обоих движках. `запрос к базе ...` есть только здесь.

Поддерживается часть фраз Vanessa Automation (`1ca tc steps`). Неподдержанный шаг — ошибка до запуска 1С, а не пропуск. Для полной библиотеки шагов используйте `va_*`.

Что нужно:
- тонкий клиент 1С, лицензия на два сеанса и дисплей (на сервере достаточно `Xvfb :77` и `DISPLAY=:77`);
- у пользователя ИБ снята «Защита от опасных действий», иначе 1С спросит разрешение на открытие внешней обработки и прогон остановится с пояснением;
- тестовая база: шаги меняют реальные данные.

## Структура репозитория

```
bin/1ca.mjs                  # Исполняемая точка входа CLI и MCP
src/
├── domain/                  # Result, ToolError, ToolEnvelope, конфиг ИБ
├── contracts/               # 67 Zod-контрактов инструментов (единый источник для CLI и MCP)
├── providers/
│   ├── platform/            # Автопоиск бинарников, загрузчик конфигов, runner, 1cv8 CLI
│   ├── xml/                 # Чистый Node.js парсер/генератор/валидатор XML 1С
│   ├── web/                 # Обёртка над Playwright-движком веб-клиента
│   ├── vanessa/             # HTTP Streamable MCP-клиент Vanessa Automation и Gherkin
│   ├── testclient/          # Менеджер/клиент тестирования: запуск, план, отчёт
│   └── standards/           # Локальный поисковый индекс v8std/АПК/BSLLS
├── application/setup.ts     # Регистрация MCP и установщик навыков с манифестом
├── server/index.ts          # MCP-сервер (stdio) + Prompts
└── cli/index.ts             # Унифицированный CLI (commander)
runtime/web-engine/          # Движок автоматизации веб-клиента 1С (Playwright Core)
runtime/test-manager/        # Обработка менеджера тестирования (исходники EPF)
data/standards/              # Тексты стандартов 1С и индекс диагностик АПК/BSLLS (из v8std)
skills/                      # Единые Agent Skills (SKILL.md)
hooks/                       # Хуки support-guard и skill-suggester (Node.js)
docs/specs/                  # Спецификации XML/DSL/Web-форматов 1С
tests/                       # Автотесты (node:test)
```

## Проверки и тесты

```bash
npm run typecheck
npm run build
npm run test:src
npm run test:live   # живая 1С: временные базы; TestManager → TestClient, .cf/.cfe/.dt, линтер (если BSL LS установлен)
# плюс Vanessa Automation по MCP, если заданы пути к её файлам:
VA_EPF=/path/vanessa-automation-single.epf CLIENT_MCP_CFE=/path/client_mcp.cfe npm run test:live
```

## Сайт

Исходники в `website/`: страницы на Markdown (`website/pages`), стили в `website/assets/site.css`, логотип в `website/assets/brand`, шрифты Golos Text и JetBrains Mono (OFL). Цвета взяты из логотипа: янтарный `#f4b400`, чернильный `#151a21`, бирюзовый `#00bfd0`; есть тёмная и светлая темы. Таблица инструментов, фразы Gherkin, навыки и счётчики собираются из кода, поэтому сайт не расходится с реестром.

```bash
npm run build && npm run website     # собрать в website/_site и проверить ссылки и якоря
```

Публикация — `.github/workflows/pages.yml` при пуше в `main`: в настройках репозитория выберите Pages → Source: GitHub Actions.

## Релиз в npm

`.github/workflows/release.yml` на каждый PR и пуш в `main` собирает пакет и пробует его так, как его запускают пользователи (`npx … setup` в пустом проекте). Тег `vX.Y.Z`, совпадающий с версией в `package.json`, публикует пакет в npm с provenance:

```bash
npm version patch            # меняет package.json и создаёт тег
git push origin main --tags
```

Для публикации нужен секрет `NPM_TOKEN` (automation token; для первой публикации он обязателен) или trusted publishing на npmjs.com для `release.yml`.

## Источники и благодарности

Проект вдохновлён и использует материалы/спецификации следующих open-source проектов (их лицензии сохранены):
- [rea](https://github.com/morluto/rea) (MIT) — расположение и формат MCP-конфигов ИИ-агентов для `setup`
- [cc-1c-skills](https://github.com/Nikolay-Shirokov/cc-1c-skills) — навыки Claude Code для 1С, Playwright-движок `web-test`, хуки и XML/DSL-спецификации.
- [vanessa-runner](https://github.com/vanessa-opensource/vanessa-runner) — CLI/MCP-раннер операций разработки и тестирования 1С.
- [vanessa-automation](https://github.com/Pr-Mex/vanessa-automation) — BDD-фреймворк тестирования 1С и протокол живых MCP-инструментов TestClient.
- [v8std](https://github.com/zeegin/v8std) — стандарты разработки 1С и индекс диагностик АПК/BSLLS/v8-code-style.

## Лицензия

GPL-3.0-or-later (см. [LICENSE](LICENSE)). Сторонние компоненты и спецификации сохраняют лицензии своих авторов.
