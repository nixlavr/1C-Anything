---
title: Инструменты
description: Справочник всех инструментов 1C-Anything: назначение, параметры и вид (чтение, изменение, опасные). Один реестр для MCP и CLI.
layout: wide
---

<p class="lead">Все {{count.tools}} инструментов описаны в одном реестре с Zod-схемами. MCP-сервер и CLI берут их оттуда, поэтому имена и параметры совпадают. Таблица собрана из кода при сборке сайта. Отбор работает по группе и виду, поиск в заголовке — по имени, описанию и параметрам.</p>

{{tools-table}}

## Вызов из терминала

Любой инструмент вызывается по имени: параметры передаются в JSON, ответ приходит в том же конверте, что и агенту.

```bash
1ca tools                                   # список с группами
1ca tools --family platform --json
1ca call db_list
1ca call standards_get --input '{"ref":"std783:1.3"}'
1ca call tc_steps
```

```json Ответ: успех
{
  "ok": true,
  "data": {
    "id": "783",
    "title": "Транзакции: правила использования",
    "code": "std783:1.3",
    "clause": { "n": "1.3", "text": "Используйте следующий паттерн для работы с транзакциями: ..." }
  },
  "evidence": { "source": "standards-index", "tool": "standards_get", "timestamp": "2026-12-22T08:28:12.930Z", "durationMs": 3 }
}
```

```json Ответ: ошибка с подсказкой
{
  "ok": false,
  "error": {
    "code": "UNSUPPORTED",
    "message": "Formatting is broken in BSL Language Server 1.0.7 (fixed upstream in 1.1.0-rc.7); files were not changed.",
    "remediation": "Install a 1.1 release: bsl_install with prerelease: true (or version >= 1.1.0), or point BSL_LS_PATH to one."
  },
  "evidence": { "source": "bsl-ls", "tool": "bsl_format", "timestamp": "2026-12-22T08:30:41.118Z", "durationMs": 2140 }
}
```

Поля `ok`, `data` или `error` (код, сообщение, `remediation` — что сделать) и `evidence` (источник, время, предупреждения, файлы-артефакты) есть у каждого инструмента.

<div class="banner warn">{{icon:warn}}<p><b>Опасные</b> инструменты меняют или удаляют данные: загрузка <code>.dt</code>, удаление расширения, загрузка конфигурации. Клиент MCP спрашивает подтверждение. У загрузок есть <code>backupTo</code>: перед изменением снимается копия.</p></div>
