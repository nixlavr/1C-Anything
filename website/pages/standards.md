---
title: Стандарты и линтер
description: Как 1C-Anything заставляет ИИ-агента писать код по стандартам разработки 1С и проверять его BSL Language Server.
---

Агент знает стандарты 1С не по памяти. Все {{count.standards}} стандартов v8std лежат в проекте и доступны офлайн по пунктам, вместе с примерами «Правильно» и «Неправильно». Код агента проверяет BSL Language Server, и каждая находка ведёт к пункту стандарта, который она нарушает.

## Тексты стандартов

```bash
1ca standards search "запрос в цикле"        # поиск по стандартам и диагностикам
1ca standards std 783                        # стандарт целиком
1ca standards std std783:1.3                 # один пункт
1ca standards catalog "Работа с запросами"   # оглавление раздела
1ca standards get UsingCancelParameter       # диагностика BSL LS и её пункты
1ca standards get 1                          # диагностика АПК по номеру
```

Источник — [v8std](https://github.com/zeegin/v8std), лицензия CC0. Обновить тексты: `npm run import:v8std`.

## Как агент следует стандартам

<div class="cards">
<div class="card"><h3>{{icon:book}}Навык <code>1c-standards</code></h3><p>Когда и какие стандарты открывать, как проверить себя перед сдачей, что написать в отчёте. <code>RULES.md</code> — краткий свод ключевых правил со ссылками на пункты.</p></div>
<div class="card"><h3>{{icon:plug}}Инструкции MCP</h3><p>Сервер требует следовать стандартам в своих <code>instructions</code>. Промпт <code>1c_coding_standards</code> отдаёт свод правил целиком, <code>1c_review_standards</code> проводит аудит.</p></div>
<div class="card"><h3>{{icon:doc}}AGENTS.md проекта</h3><p>Для агентов без навыков: <code>1ca standards agents-md ./AGENTS.md</code> добавит или обновит блок, остальной текст файла останется.</p></div>
<div class="card"><h3>{{icon:shield}}Хук для Claude Code</h3><p><code>standards-reminder</code> перед первой правкой <code>.bsl</code> в сессии напоминает ключевые правила. Выключается через <code>"standardsReminder": "off"</code> в <code>.v8-project.json</code>.</p></div>
</div>

## Линтер: BSL Language Server

[BSL Language Server](https://github.com/1c-syntax/bsl-language-server) проверяет код больше чем 150 диагностиками: ошибки, нарушения стандартов, сложность, мёртвый код. 1C-Anything ставит его из официального релиза на GitHub. Берётся сборка со встроенной Java, архив сверяется с sha256, который публикует GitHub.

```bash
1ca bsl install                      # последний стабильный релиз
1ca bsl install --prerelease         # кандидат в релиз (нужен для format в 1.0.x)
1ca bsl status                       # установленные версии
1ca bsl lint ./src/cf --files CommonModules/ОбщегоНазначения --min-severity Warning
1ca bsl format ./src/cf/CommonModules/ОбщегоНазначения/Ext/Module.bsl
```

```text Вывод: 1ca bsl lint runtime/test-manager --max 4
TestManager/Forms/Форма/Ext/Form/Module.bsl:100:11 Warning CognitiveComplexity: Уменьшите когнитивную сложность "ВыполнитьСценарий" с 16 до 15
TestManager/Forms/Форма/Ext/Form/Module.bsl:164:9 Warning CognitiveComplexity: Уменьшите когнитивную сложность "ВыполнитьШаг" с 59 до 15
TestManager/Forms/Форма/Ext/Form/Module.bsl:164:9 Warning CyclomaticComplexity: Уменьшите цикломатическую сложность "ВыполнитьШаг" с 47 до 20
TestManager/Forms/Форма/Ext/Form/Module.bsl:338:2 Warning IfElseIfEndsWithElse: Синтаксическая конструкция вида "Если...Тогда...ИначеЕсли..." должна содержать ветвь "Иначе".

2 files, 127 diagnostics (Warning 45, Information 80, Hint 2), list truncated
```

Если диагностика связана с пунктом стандарта, он печатается в конце строки: `UsingCancelParameter` → `[std686:1]`, `ParseError` → `[std439:3]`. В ответе MCP тот же пункт лежит в поле `standards`.

Линтуйте всё дерево исходников и сужайте отчёт параметром `files` до изменённых модулей. Некоторым проверкам нужен окружающий контекст: `Configuration.xml`, формы, общие модули. Настройки диагностик берутся из `.bsl-language-server.json` рядом с исходниками. Своя копия задаётся в `BSL_LS_PATH`.

## Порядок работы агента

1. Перед изменением открыть нужные стандарты (`standards_search`, `standards_get`).
2. Написать код по `RULES.md` и найденным пунктам.
3. Прогнать `bsl_lint` по изменённым модулям, исправить ошибки и предупреждения, прочитать пункты из `standards`.
4. В отчёте назвать применённые пункты и оставшиеся находки с причиной.
