---
title: Начальная страница
description: 1C-Anything — один набор инструментов для ИИ-агентов и разработчиков 1С:Предприятия: MCP-сервер, CLI и навыки для разработки, тестирования и работы в живой базе.
layout: wide
---

<section class="hero">
<div>
<h2 class="hero-title" id="intro">ИИ-агент работает с 1С <em>как разработчик</em>: пишет, загружает, открывает формы и проверяет</h2>
<p class="lead">1C-Anything — MCP-сервер, CLI и навыки на Node.js для 1С:Предприятия 8.3. Агент выгружает и загружает конфигурацию, генерирует и проверяет XML-исходники, открывает формы в живой базе, заполняет данные, проводит документы и запускает <code>.feature</code>-сценарии. Пишет код по стандартам 1С и проверяет его BSL Language Server.</p>
<div class="cmdbar">
<a class="btn default large" href="install.html">Установить</a>
<a class="btn large" href="examples.html">Примеры</a>
<span class="sep"></span>
<a class="btn quiet large" href="{{repo}}">Исходники на GitHub</a>
</div>
</div>
<div class="mock" aria-label="Пример отчёта о прогоне сценария">
<div class="mock-bar"><b>tc_run_feature</b><span>· goods-receipt.feature</span><span class="spacer"></span></div>
<div class="table-wrap" style="border:0;border-radius:0">
<table>
<thead><tr><th>Сценарий</th><th>Шаги</th><th>Состояние</th></tr></thead>
<tbody>
<tr class="grouprow"><td colspan="3">Поступление товаров</td></tr>
<tr><td>Создание номенклатуры «Ноутбук Pro 14»</td><td class="num">11</td><td><span class="chip ok">Пройден</span></td></tr>
<tr><td>Создание номенклатуры «Монитор 27 4K»</td><td class="num">11</td><td><span class="chip ok">Пройден</span></td></tr>
<tr class="current"><td>Создание и проведение поступления</td><td class="num">25</td><td><span class="chip ok">Пройден</span></td></tr>
</tbody>
</table>
</div>
<div class="mock-foot"><span>TestManager → TestClient · 1С 8.3.27</span><span class="mono">3 сценария · 47 шагов</span></div>
</div>
</section>

<div class="section">
<div class="section-head"><span class="caption" id="numbers">Что внутри</span><p>все числа посчитаны по коду при сборке сайта</p></div>
<div class="metrics">
<a class="metric" href="tools.html"><span class="badge blue">{{icon:grid}}</span><span><span class="label">Инструменты</span><br><span class="value">{{count.tools}}<small>MCP и CLI</small></span></span></a>
<a class="metric" href="skills.html"><span class="badge green">{{icon:book}}</span><span><span class="label">Навыки</span><br><span class="value">{{count.skills}}<small>SKILL.md</small></span></span></a>
<a class="metric" href="standards.html"><span class="badge amber">{{icon:shield}}</span><span><span class="label">Стандарты</span><br><span class="value">{{count.standards}}<small>v8std, офлайн</small></span></span></a>
<a class="metric" href="testing.html"><span class="badge grey">{{icon:check-doc}}</span><span><span class="label">Фразы Gherkin</span><br><span class="value">{{count.phrases}}<small>без Vanessa</small></span></span></a>
</div>
</div>

<div class="section">
<div class="section-head"><h2 id="families">Группы инструментов</h2><p>один реестр: одни и те же инструменты доступны агенту по MCP и человеку в терминале</p></div>

{{family-cards}}

</div>

<div class="section">
<div class="section-head"><h2 id="how">Как это работает</h2></div>
<div class="split">
<div class="steps">
<div class="step"><div><h3 id="how-setup">Подключите к агенту</h3><p><code>1ca setup --agent claude-code --with-skills</code> регистрирует MCP-сервер и ставит навыки. Поддерживаются Claude Code, Cursor, Gemini CLI, VS Code и OpenCode.</p></div></div>
<div class="step"><div><h3 id="how-config">Опишите базы</h3><p><code>.v8-project.json</code> в корне проекта: пути к платформе, базы, пользователи, исходники. Формат совместим с cc-1c-skills, читаются и <code>autumn-properties.json</code> / <code>VRUNNER_*</code> из vanessa-runner.</p></div></div>
<div class="step"><div><h3 id="how-work">Ставьте задачу словами</h3><p>«Добавь реквизит, загрузи в базу и проверь, что документ проводится». Агент правит XML, проверяет его, делает резервную копию, загружает и открывает форму в клиенте тестирования.</p></div></div>
</div>
<div>

```bash
git clone https://github.com/nixlavr/1C-Anything && cd 1C-Anything
npm ci && npm run build && npm link   # команда 1ca в PATH
1ca doctor                          # что найдено: 1С, браузер, конфиг проекта
1ca setup --agent claude-code --with-skills
1ca tc run ./features/receipt.feature --db dev
```

<div class="banner info">{{icon:info}}<p>Каждый инструмент возвращает единый конверт: <code>ok</code>, данные, ошибку с кодом и подсказкой, что делать, журнал команд с маскированными паролями. Агенту не нужно разбирать вывод 1С.</p></div>
</div>
</div>
</div>

<div class="section">
<div class="section-head"><h2 id="sources">На чём основан</h2><p>идеи и материалы открытых проектов, их лицензии сохранены</p></div>
<div class="table-wrap">
<table>
<thead><tr><th>Проект</th><th>Что взято</th></tr></thead>
<tbody>
<tr><td><a href="https://github.com/Nikolay-Shirokov/cc-1c-skills">cc-1c-skills</a></td><td>движок веб-клиента на Playwright, спецификации XML и DSL, хуки, формат <code>.v8-project.json</code></td></tr>
<tr><td><a href="https://github.com/vanessa-opensource/vanessa-runner">vanessa-runner</a></td><td>операции с базами, конфигурацией и расширениями, настройки <code>autumn-properties.json</code></td></tr>
<tr><td><a href="https://github.com/Pr-Mex/vanessa-automation">vanessa-automation</a></td><td>фразы Gherkin, мост к живым MCP-инструментам TestClient</td></tr>
<tr><td><a href="https://github.com/zeegin/v8std">v8std</a></td><td>тексты стандартов разработки (CC0), индекс диагностик АПК и BSL LS</td></tr>
<tr><td><a href="https://github.com/1c-syntax/bsl-language-server">bsl-language-server</a></td><td>линтер и форматтер, ставится из официальных релизов</td></tr>
</tbody>
</table>
</div>
</div>
