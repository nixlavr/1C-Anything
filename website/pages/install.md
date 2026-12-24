---
title: Установка
description: Как поставить 1C-Anything, подключить MCP-сервер и навыки к ИИ-агенту и описать базы проекта.
---

<div class="banner info">{{icon:info}}<p>Нужен Node.js 22 или новее. Платформа 1С 8.3 нужна для работы с базами и тестирования. XML-инструменты, стандарты и линтер работают без неё.</p></div>

## Одной командой {#npx}

Откройте в терминале папку проекта 1С и попросите агента:

<div class="agent-terminal">
<div class="agent-terminal-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Ваш агент</span><span class="spacer"></span><button class="btn quiet copy" type="button" data-copy-text="#install-prompt">{{icon:copy}}<span>Копировать</span></button></div>
<p class="agent-prompt"><span class="prompt-mark" aria-hidden="true">›</span><span id="install-prompt">Установи 1C-Anything и подключи его к этому агенту через <code>npx 1c-anything@latest setup</code> — вместе с навыками и BSL Language Server. Покажи мне план установки на согласование, затем проверь установку.</span></p>
</div>

Агент запустит `setup`, покажет план и после вашего «да» выполнит его с `--yes`. Можно и самому:

```bash
npx 1c-anything@latest setup              # план, вопрос «Apply this plan?», установка и проверка
npx 1c-anything@latest setup --dry-run    # только план
npx 1c-anything@latest setup --verify     # проверить готовую установку
npx 1c-anything@latest setup --global     # для всех проектов: пользовательский конфиг агента
npx 1c-anything@latest setup --v8path "C:\Program Files\1cv8\8.3.27.2342"   # платформа 1С не в стандартной папке
```

`setup` делает четыре вещи:

| Шаг | Что происходит | Отключить |
|---|---|---|
| MCP-сервер | запись `1c-anything` в конфиг агента, прежний файл сохраняется как `.bak`; агент запускает `npx -y 1c-anything@<версия> mcp`, с `--v8path` — с переменной `V8PATH` | — |
| Навыки | {{count.skills}} `SKILL.md` в папку навыков агента | `--no-skills` |
| BSL Language Server | последний релиз с GitHub (около 170 МБ, sha256 сверяется, Java внутри) в `~/.cache/1c-anything/bsl-ls` | `--no-bsl` |
| Проверка | конфиг читается, сервер отвечает по stdio со всеми {{count.tools}} инструментами, навыки на месте, линтер запускается, найдена ли платформа 1С | — |

```text План установки (без терминала агент видит этот текст)
1C-Anything 0.1.0 setup plan
  Agent:    claude-code (detected by CLAUDECODE; another one: --agent claude-code|cursor|gemini|vscode|opencode|claude-desktop)
  Project:  /home/dev/erp (every project: --global)
  Platform: 8.3.27.1688 /opt/1cv8/x86_64/8.3.27.1688/1cv8, /opt/1cv8/x86_64/8.3.27.1688/1cv8c (found in PATH or the standard folders)

  1. Register the 1c-anything MCP server
     → /home/dev/erp/.mcp.json
     new file; starts as: npx -y 1c-anything@0.1.0 mcp
  2. Install 9 agent skills
     → /home/dev/erp/.claude/skills
     1c-anything, 1c-bsl-lint, 1c-cf-cfe-dt, 1c-development, 1c-forms, 1c-standards, 1c-testclient, 1c-vanessa-testing, 1c-web-testing
  3. Install BSL Language Server (linter) from its latest GitHub release
     → /home/dev/.cache/1c-anything/bsl-ls
     downloads bsl-language-server_nix.zip (about 170 MB) from github.com/1c-syntax/bsl-language-server, checks its sha256; Java is bundled

Nothing was changed. Show this plan to the user; after they approve it, apply it with:
  npx 1c-anything@0.1.0 setup --agent claude-code --yes
```

```text Проверка после установки
Verification
  ✓ mcp-config .mcp.json: npx -y 1c-anything@0.1.0 mcp
  ✓ mcp-server 1c-anything 0.1.0 answers over stdio with {{count.tools}} tools
  ✓ skills     9 skills in /home/dev/erp/.claude/skills
  ✓ bsl        1.1.0 (/home/dev/.cache/1c-anything/bsl-ls/1.1.0/bsl-language-server/bin/bsl-language-server)
  ✓ platform   /opt/1cv8/x86_64/8.3.27.1688/1cv8, /opt/1cv8/x86_64/8.3.27.1688/1cv8c
```

После установки перезапустите агента или перечитайте его MCP-серверы, чтобы он запустил 1c-anything.

### Агенты {#agents}

Агент определяется сам: по переменным окружения (Claude Code, Codex, Cursor, Gemini CLI, Antigravity, OpenCode, Copilot CLI), затем по файлам в проекте. Другой агент задаётся явно, например `--agent grok`; все значения — в таблице [ниже](#manual).

```bash
npx 1c-anything@latest setup --agent codex --global         # Codex CLI, расширение Codex и приложение ChatGPT
npx 1c-anything@latest setup --agent antigravity --global
npx 1c-anything@latest setup --agent grok --global
```

- **Codex и ChatGPT.** `--agent chatgpt` — то же, что `--agent codex`: Codex CLI, его расширение для IDE и приложение ChatGPT для компьютера читают один `config.toml`. Проектный `.codex/config.toml` действует только в проекте, который вы отметили в Codex как доверенный. ChatGPT в браузере локальные серверы не запускает.
- **Codex и Grok Build.** В `config.toml` меняется только таблица `[mcp_servers.1c-anything]`, комментарии и остальные настройки сохраняются. Если сервер записан там иначе (одной строкой в `mcp_servers`), `setup` остановится и назовёт строку.
- **Время ожидания.** Выгрузка и загрузка баз идут минутами. Для Codex, Antigravity и Kimi Code `setup` записывает 15 минут на вызов инструмента, для Codex, Grok Build и Kimi Code — минуту на запуск сервера. Ваши значения не меняются.
- **Windsurf** стал Devin Desktop; `--agent windsurf` пишет его пользовательский конфиг.

### Для всех проектов {#global}

По умолчанию `setup` подключает 1C-Anything к одному проекту — текущей папке или `--project-dir`. С `--global` MCP-сервер и навыки пишутся в пользовательский конфиг агента и работают во всех проектах (пути — в таблице [ниже](#manual)). Для Claude Code это то же, что `claude mcp add --scope user`: запись в `~/.claude.json` и навыки в `~/.claude/skills`. Такая запись запускает `npx -y --prefix <домашняя папка> 1c-anything@<версия> mcp`: `--prefix` нужен, чтобы npx брал пакет из npm в любой папке, в том числе в клоне исходников 1C-Anything, где без него сервер не стартует. `--global` и `--project-dir` вместе не используются.

Чаты приложения Claude не видят серверов Claude Code: у приложения свой конфиг, `claude_desktop_config.json`. Его заполняет `setup --agent claude-desktop` — всегда на уровне пользователя, без `--global` и `--project-dir`. Навыки из папки приложение не читает, поэтому `setup` их пропускает. После установки приложение нужно закрыть полностью и открыть снова.

### Путь к платформе {#v8path}

Платформа 1С ищется в `PATH` и стандартных папках (см. ниже). Если она в другом месте, укажите её в `--v8path`: папку с `1cv8` и `1cv8c`, папку версии над её `bin` (`C:\1cv8\8.3.27.2342` → `…\bin`) или сам файл. Путь проверяется до установки и записывается в MCP-сервер как переменная `V8PATH`, поэтому его видят `env_doctor`, работа с базами и тесты в любом проекте. Повторный `setup` без `--v8path` сохраняет записанный путь. В терминале, если платформа не найдена, `setup` спросит путь сам (Enter — пропустить).

```bash
npx 1c-anything@latest setup --global --v8path "D:\1cv8\8.3.27.2342"
```

### Windows {#windows}

Поставьте Node.js 22 LTS с [nodejs.org](https://nodejs.org/) или `winget install OpenJS.NodeJS.LTS`, откройте PowerShell в папке проекта:

```bash
npx 1c-anything@latest setup
```

Для Windows MCP-сервер записывается как `cmd /c npx -y 1c-anything@<версия> mcp`. Платформа ищется в `PATH`, затем в `C:\Program Files\1cv8` и `C:\Program Files (x86)\1cv8`; другой путь задаётся в [`--v8path`](#v8path) или в `v8path` файла `.v8-project.json`.

### Linux {#linux}

Node.js 22 из пакетов дистрибутива, [NodeSource](https://github.com/nodesource/distributions) или `nvm`. Платформа ищется в `PATH`, затем в `/opt/1cv8` и `/opt/1C/v8.3`. Для клиента тестирования на сервере без экрана нужен Xvfb (см. ниже).

### macOS {#macos}

`brew install node@22`. На macOS платформа 1С ищется только в `PATH`: укажите папку с `1cv8` и `1cv8c` в [`--v8path`](#v8path), в `v8path` файла `.v8-project.json` или в переменной `V8PATH`.

## Из исходников {#from-source}

```bash
git clone https://github.com/nixlavr/1C-Anything
cd 1C-Anything
npm ci
npm run build
npm link                         # команды 1ca и 1c-anything в PATH
cd /path/to/my-1c-project
1ca setup                        # то же, но MCP-сервер запускается из этой копии
```

## Подключить вручную {#manual}

Куда `setup` пишет для каждого агента:

| Агент | Файл MCP | Навыки | С `--global` |
|---|---|---|---|
| Claude Code | `.mcp.json` | `.claude/skills` | `~/.claude.json`, `~/.claude/skills` |
| Cursor | `.cursor/mcp.json` | `.cursor/skills` | `~/.cursor/mcp.json`, `~/.cursor/skills` |
| Gemini CLI | `.gemini/settings.json` | `.gemini/skills` | `~/.gemini/settings.json`, `~/.gemini/skills` |
| VS Code | `.vscode/mcp.json` | `.agents/skills` (для Copilot: `1ca skills install copilot`) | `mcp.json` профиля (`%APPDATA%\Code\User`, `~/Library/Application Support/Code/User`, `~/.config/Code/User`), `~/.copilot/skills` |
| OpenCode | `opencode.json` | `.opencode/skills` | `~/.config/opencode/opencode.json`, `~/.config/opencode/skills` |
| Codex, ChatGPT (`codex`) | `.codex/config.toml` | `.agents/skills` | `~/.codex/config.toml` (или `$CODEX_HOME`), `~/.agents/skills` |
| Antigravity (`antigravity`) | `.agents/mcp_config.json` | `.agents/skills` | `~/.gemini/config/mcp_config.json`, `~/.gemini/config/skills` |
| Grok Build (`grok`) | `.grok/config.toml` | `.agents/skills` | `~/.grok/config.toml` (или `$GROK_HOME`), `~/.agents/skills` |
| GitHub Copilot CLI (`copilot`) | `.github/mcp.json` | `.github/skills` | `~/.copilot/mcp-config.json` (или `$COPILOT_HOME`), `~/.copilot/skills` |
| Qwen Code (`qwen`) | `.qwen/settings.json` | `.agents/skills` | `~/.qwen/settings.json` (или `$QWEN_HOME`), `~/.agents/skills` |
| Kimi Code (`kimi`) | `.kimi-code/mcp.json` | `.agents/skills` | `~/.kimi-code/mcp.json` (или `$KIMI_CODE_HOME`), `~/.agents/skills` |
| Kiro (`kiro`) | `.kiro/settings/mcp.json` | `.kiro/skills` | `~/.kiro/settings/mcp.json`, `~/.kiro/skills` |
| Factory Droid (`droid`) | `.factory/mcp.json` | `.factory/skills` | `~/.factory/mcp.json`, `~/.factory/skills` |
| Windsurf / Devin (`windsurf`) | — | — | всегда: `devin/mcp_config.json` в `%APPDATA%` или `~/.config`, `~/.agents/skills` |
| Приложение Claude (`--agent claude-desktop`) | — | — | всегда: `claude_desktop_config.json` (`%APPDATA%\Claude`, `~/Library/Application Support/Claude`), навыки не ставятся |

Навыки отдельно, в том числе для Cline, Roo, Kilo, Augment и общего каталога `.agents`:

```bash
1ca skills list
1ca skills install codex --project-dir /path/to/my-1c-project
1ca skills uninstall codex --project-dir /path/to/my-1c-project
```

### Вручную

Любой клиент MCP с транспортом stdio:

```json .mcp.json
{
  "mcpServers": {
    "1c-anything": {
      "command": "node",
      "args": ["/path/to/1C-Anything/bin/1ca.mjs", "mcp"]
    }
  }
}
```

Для агентов с TOML (Codex, Grok Build):

```toml config.toml
[mcp_servers.1c-anything]
command = "node"
args = ["/path/to/1C-Anything/bin/1ca.mjs", "mcp"]
startup_timeout_sec = 60
```

Сервер отдаёт {{count.tools}} инструментов с подсказками `readOnly` и `destructive`. Агент видит, что безопасно, а что требует подтверждения. Ещё он отдаёт промпты `1c_develop_feature`, `1c_test_in_web`, `1c_coding_standards` и `1c_review_standards`.

## Описать базы проекта

Файл `.v8-project.json` в корне проекта 1С. Инструменты принимают `dbId` (идентификатор, псевдоним или ветка git), а пути и пароли берут отсюда.

```json .v8-project.json
{
  "v8path": "C:\\Program Files\\1cv8\\8.3.27.1688\\bin",
  "databases": [
    {
      "id": "dev",
      "name": "Разработка",
      "type": "file",
      "path": "C:\\Bases\\MyApp_Dev",
      "user": "Администратор",
      "password": "",
      "aliases": ["dev", "разработка"],
      "branches": ["dev", "feature/*"],
      "configSrc": "src\\cf",
      "webUrl": "http://localhost:8081/dev"
    },
    {
      "id": "test",
      "type": "server",
      "server": "srv01",
      "ref": "MyApp_Test",
      "user": "Администратор",
      "branches": ["main", "release/*"]
    }
  ],
  "default": "dev"
}
```

Полный пример с хранилищем, расширениями и настройками веб-тестов лежит в [`.v8-project.example.json`]({{repo}}/blob/main/.v8-project.example.json). Можно обойтись без файла:

- `autumn-properties.json` и `env.json` от vanessa-runner;
- переменные `VRUNNER_IBCONNECTION`, `VRUNNER_DBUSER`, `VRUNNER_DBPWD`, `V8PATH`;
- параметры `ibConnection`, `user`, `password` прямо в вызове инструмента.

> Пароли маскируются в журнале команд и в выводе `config_info`. Не храните боевые пароли в репозитории: держите `.v8-project.json` вне git или задавайте пароль переменной окружения.

## Для тестирования и линтера

### Клиент тестирования

Тонкий клиент 1С, лицензия на два сеанса и дисплей. На сервере без экрана хватит виртуального:

```bash
Xvfb :77 -screen 0 1920x1080x24 &
export DISPLAY=:77
1ca tc run ./features/smoke.feature --db dev --dry-run   # проверка фраз без 1С
```

У пользователя базы снимите «Защиту от опасных действий». Иначе 1С спросит разрешение открыть внешнюю обработку.

### Веб-клиент

Нужен опубликованный на веб-сервере адрес базы (`webUrl`) и Chromium или Chrome. `1ca doctor` покажет найденный браузер; путь можно задать в `CHROME_PATH` или `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.

### BSL Language Server

```bash
1ca bsl install          # последний стабильный релиз с GitHub, sha256 сверяется, Java встроена
1ca bsl status
```

## Проверить установку

```bash
1ca doctor
1ca tools --family testclient
1ca standards std 783:1.3
1ca xml cf-info ./src/cf
```
