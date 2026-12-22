---
title: Установка
description: Как поставить 1C-Anything, подключить MCP-сервер и навыки к ИИ-агенту и описать базы проекта.
---

<div class="banner info">{{icon:info}}<p>Нужен Node.js 22 или новее. Платформа 1С 8.3 нужна для работы с базами и тестирования. XML-инструменты, стандарты и линтер работают без неё.</p></div>

## Поставить

```bash
git clone https://github.com/nixlavr/1C-Anything
cd 1C-Anything
npm ci
npm run build
npm link            # команды 1ca и 1c-anything появятся в PATH
1ca doctor          # что найдено: 1cv8, 1cv8c, ibcmd, oscript, браузер, конфиг проекта
```

Без `npm link` запускайте `node ./bin/1ca.mjs` вместо `1ca`.

## Подключить к агенту

Команда `setup` дописывает MCP-сервер в конфиг агента внутри проекта 1С. Перед изменением рядом кладётся копия `.bak`. С флагом `--with-skills` она ставит и навыки.

```bash
cd /path/to/my-1c-project
1ca setup --agent claude-code --with-skills   # .mcp.json + .claude/skills
1ca setup --agent cursor --with-skills        # .cursor/mcp.json + .cursor/skills
1ca setup --agent gemini --with-skills        # .gemini/settings.json
1ca setup --agent vscode                      # .vscode/mcp.json (навыки — в .agents/skills)
1ca setup --agent opencode                    # opencode.json
```

| Агент | Файл MCP | Навыки |
|---|---|---|
| Claude Code | `.mcp.json` | `.claude/skills` |
| Cursor | `.cursor/mcp.json` | `.cursor/skills` |
| Gemini CLI | `.gemini/settings.json` | `.gemini/skills` |
| VS Code | `.vscode/mcp.json` | `.agents/skills` (для Copilot: `1ca skills install copilot`) |
| OpenCode | `opencode.json` | `.opencode/skills` |

Навыки отдельно, в том числе для Codex, Windsurf, Cline, Roo, Kilo, Kiro, Augment и общего каталога `.agents`:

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
