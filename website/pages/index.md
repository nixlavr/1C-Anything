---
title: Начальная страница
description: 1C-Anything — MCP-сервер, CLI и навыки для ИИ-агентов, которые разрабатывают и тестируют на 1С:Предприятии. Ставится одной командой npx 1c-anything@latest setup.
layout: landing
---

<section class="landing-hero" aria-labelledby="intro">
<div class="hero-text">
<p class="hero-pill"><span>MCP</span><span>CLI</span><span>навыки</span><span>BSL LS</span><span>v8std</span></p>
<h1 id="intro">Ваш ИИ-агент работает с 1С.<br><em>Как разработчик, а не как чат.</em></h1>
<p class="hero-sub">Агент выгружает и загружает конфигурацию, правит XML и модули, открывает формы в живой базе, заполняет документы, проводит их и проверяет результат.</p>
<p class="hero-sub">Код он пишет по стандартам 1С и проверяет линтером BSL Language Server.</p>
<div class="cmdbar hero-actions">
<a class="btn default large" href="#install">Установить</a>
<a class="btn large" href="#showcase">Посмотреть пример ↓</a>
</div>
<p class="hero-links"><a href="{{repo}}">{{icon:github}}Исходники на GitHub</a><a href="https://www.npmjs.com/package/1c-anything">{{icon:package}}Пакет npm</a></p>
</div>
<div class="hero-box" aria-hidden="true"><img class="on-dark" src="assets/brand/box-dark.webp" width="532" height="800" alt=""><img class="on-light" src="assets/brand/box-light.webp" width="529" height="800" alt=""></div>
</section>

<section class="setup-card" id="install" aria-labelledby="install-title">
<div class="setup-agent">
<h2 id="install-title">Установить 1C-Anything</h2>
<p class="muted">Агента ещё нет? Подойдёт Claude Code, Codex, Cursor, Gemini CLI, Antigravity, Grok Build, VS Code или OpenCode. <a href="install.html#agents">Как выбрать →</a></p>
<p>Скопируйте в своего агента:</p>
<div class="agent-terminal">
<div class="agent-terminal-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Ваш агент</span><span class="spacer"></span><button class="btn quiet copy" type="button" data-copy-text="#install-prompt">{{icon:copy}}<span>Копировать</span></button></div>
<p class="agent-prompt"><span class="prompt-mark" aria-hidden="true">›</span><span id="install-prompt">Установи 1C-Anything и подключи его к этому агенту через <code>npx 1c-anything@latest setup</code> — вместе с навыками и BSL Language Server. Покажи мне план установки на согласование, затем проверь установку.</span><span class="cursor" aria-hidden="true"></span></p>
</div>
</div>
<div class="setup-side">
<details open>
<summary>Или выполните в терминале:</summary>
<div class="inline-code"><code id="setup-command">npx 1c-anything@latest setup</code><button class="btn quiet copy" type="button" data-copy-text="#setup-command">{{icon:copy}}<span>Копировать</span></button></div>
<p class="caption-text">Подтвердите план, затем перезапустите агента.</p>
</details>
<details open>
<summary>Что будет установлено</summary>
<ul class="setup-list">
<li>{{icon:plug}}<span><b>MCP-сервер</b> — {{count.tools}} инструментов в конфиге агента</span></li>
<li>{{icon:book}}<span><b>{{count.skills}} навыков</b> — порядок работы для агента</span></li>
<li>{{icon:layers}}<span><b>BSL Language Server</b> — линтер из официального релиза</span></li>
<li>{{icon:check-doc}}<span><b>Проверка</b> — сервер запускается, навыки на месте, линтер отвечает</span></li>
</ul>
</details>
<p class="setup-platforms">Для вашей системы: <a href="install.html#windows">Windows</a> · <a href="install.html#linux">Linux</a> · <a href="install.html#macos">macOS</a> · <a href="install.html#from-source">из исходников</a></p>
</div>
</section>

<section class="showcase" id="showcase" aria-label="Примеры работы">
<div class="segments showcase-tabs" role="tablist" aria-label="Примеры" hidden>
<button type="button" role="tab" id="tab-document" aria-controls="panel-document" aria-selected="true">Документ</button>
<button type="button" role="tab" id="tab-journal" aria-controls="panel-journal" aria-selected="false" tabindex="-1">Проведение</button>
<button type="button" role="tab" id="tab-report" aria-controls="panel-report" aria-selected="false" tabindex="-1">Отчёт</button>
<button type="button" role="tab" id="tab-lint" aria-controls="panel-lint" aria-selected="false" tabindex="-1">Линтер</button>
<button type="button" role="tab" id="tab-standards" aria-controls="panel-standards" aria-selected="false" tabindex="-1">Стандарты</button>
</div>

<div class="showcase-panel" role="tabpanel" id="panel-document" aria-labelledby="tab-document">
<div class="chat">
<div class="chat-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Ваш агент</div>
<p class="chat-user">Создай в dev поступление от «Арна Логистик»: 4 ноутбука по 120 000 и 2 монитора по 40 000.</p>
<p class="chat-tool"><span class="chip info plain">tc_run_scenario</span> открыл форму, заполнил шапку и две строки</p>
<p class="chat-answer">Документ заполнен, сумма 560 000,00. Провести?</p>
<p class="chat-evidence"><span class="chip ok plain">Доказательство</span> состояние формы из клиента тестирования</p>
</div>
<figure class="app-window"><figcaption><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Тонкий клиент 1С · открыт клиентом тестирования</figcaption><img src="assets/screens/testclient-document.webp" width="1078" height="661" alt="Форма документа «Поступление товаров» в тонком клиенте 1С: комментарий и две строки товаров заполнены агентом" loading="lazy"></figure>
</div>

<div class="showcase-panel" role="tabpanel" id="panel-journal" aria-labelledby="tab-journal">
<div class="chat">
<div class="chat-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Ваш агент</div>
<p class="chat-user">Да, проведи и проверь, что документ провёлся.</p>
<p class="chat-tool"><span class="chip info plain">tc_run_scenario</span> «Провести и закрыть», затем запрос к базе</p>
<p class="chat-answer">Проведён: № 000000001. Запрос по <code>Документ.ПоступлениеТоваров</code> с отбором <code>Проведен</code> вернул одну строку.</p>
<p class="chat-evidence"><span class="chip ok plain">assertQuery</span> 1 строка, ожидалось ≥ 1</p>
</div>
<figure class="app-window"><figcaption><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Список документов после проведения</figcaption><img src="assets/screens/testclient-journal.webp" width="1078" height="661" alt="Список документов «Поступление товаров» с проведённым документом 000000001" loading="lazy"></figure>
</div>

<div class="showcase-panel" role="tabpanel" id="panel-report" aria-labelledby="tab-report">
<div class="chat">
<div class="chat-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Ваш агент</div>
<p class="chat-user">Сформируй «Остатки товаров» и проверь остаток монитора.</p>
<p class="chat-tool"><span class="chip info plain">selectCommand</span> Закупки → Остатки товаров → Сформировать</p>
<p class="chat-answer">Монитор: 1 234,50. Табличный документ совпал с шаблоном, ячейка R4C3 — «1 234,50».</p>
<p class="chat-evidence"><span class="chip ok plain">assertSpreadsheet</span> содержимое табличного документа</p>
</div>
<figure class="app-window"><figcaption><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Отчёт, сформированный по команде</figcaption><img src="assets/screens/testclient-report.webp" width="1078" height="661" alt="Форма «Остатки товаров» со сформированным табличным документом" loading="lazy"></figure>
</div>

<div class="showcase-panel" role="tabpanel" id="panel-lint" aria-labelledby="tab-lint">
<div class="chat">
<div class="chat-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Ваш агент</div>
<p class="chat-user">Проверь модуль формы менеджера тестирования линтером.</p>
<p class="chat-tool"><span class="chip info plain">bsl_lint</span> BSL Language Server по исходникам обработки</p>
<p class="chat-answer">Ошибок нет, 45 предупреждений. Главное — <code>ВыполнитьШаг</code>: когнитивная сложность 59 при норме 15. Предлагаю вынести каждое действие в отдельную процедуру.</p>
<p class="chat-evidence"><span class="chip ok plain">Доказательство</span> отчёт BSL LS 1.1.0</p>
</div>
<figure class="app-window terminal-window"><figcaption><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Терминал · 1ca bsl lint runtime/test-manager --max 4</figcaption>

<pre><code><span class="tok-c">TestManager/Forms/Форма/Ext/Form/Module.bsl:100:11</span> <span class="tok-n">Warning</span> CognitiveComplexity: Уменьшите когнитивную сложность "ВыполнитьСценарий" с 16 до 15
<span class="tok-c">TestManager/Forms/Форма/Ext/Form/Module.bsl:164:9</span> <span class="tok-n">Warning</span> CognitiveComplexity: Уменьшите когнитивную сложность "ВыполнитьШаг" с 59 до 15
<span class="tok-c">TestManager/Forms/Форма/Ext/Form/Module.bsl:164:9</span> <span class="tok-n">Warning</span> CyclomaticComplexity: Уменьшите цикломатическую сложность "ВыполнитьШаг" с 47 до 20
<span class="tok-c">TestManager/Forms/Форма/Ext/Form/Module.bsl:338:2</span> <span class="tok-n">Warning</span> IfElseIfEndsWithElse: Синтаксическая конструкция вида "Если...Тогда...ИначеЕсли..." должна содержать ветвь "Иначе".

<span class="tok-k">2 files, 127 diagnostics</span> (Warning 45, Information 80, Hint 2), list truncated</code></pre>
</figure>
</div>

<div class="showcase-panel" role="tabpanel" id="panel-standards" aria-labelledby="tab-standards">
<div class="chat">
<div class="chat-head"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Ваш агент</div>
<p class="chat-user">Как правильно записать документ в транзакции?</p>
<p class="chat-tool"><span class="chip info plain">standards_get</span> std783:1.3, текст стандарта из v8std</p>
<p class="chat-answer">По пункту std783:1.3: <code>НачатьТранзакцию()</code> прямо перед <code>Попытка</code>, блокировка и запись внутри, <code>ЗафиксироватьТранзакцию()</code> последней строкой попытки. В исключении сначала <code>ОтменитьТранзакцию()</code>, затем запись в журнал регистрации и <code>ВызватьИсключение</code>.</p>
<p class="chat-evidence"><span class="chip ok plain">Источник</span> v8std.ru/std/783</p>
</div>
<figure class="app-window terminal-window"><figcaption><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>Ответ standards_get · std783:1.3 (сокращено)</figcaption>

<pre><code><span class="tok-k">std783</span> Транзакции: правила использования
Стандарты разработки / Реализация обработки данных / Обработка и модификация данных

<span class="tok-n">1.3</span> Используйте следующий паттерн для работы с транзакциями:

<span class="tok-k">НачатьТранзакцию</span>(); <span class="tok-c">// (1)</span>
<span class="tok-k">Попытка</span>
    БлокировкаДанных = <span class="tok-k">Новый</span> БлокировкаДанных;
    ЭлементБлокировкиДанных = БлокировкаДанных.Добавить(<span class="tok-s">"Документ.ПриходнаяНакладная"</span>);
    …
    ДокументОбъект.Записать();
    <span class="tok-k">ЗафиксироватьТранзакцию</span>(); <span class="tok-c">// (3)</span>
<span class="tok-k">Исключение</span>
    <span class="tok-k">ОтменитьТранзакцию</span>(); <span class="tok-c">// (4)</span>
    ЗаписьЖурналаРегистрации(…); <span class="tok-c">// (5)</span>
    <span class="tok-k">ВызватьИсключение</span>; <span class="tok-c">// (6)</span>
<span class="tok-k">КонецПопытки</span>;</code></pre>
</figure>
</div>
<p class="showcase-note">Снимки сделаны в демо-базе: агент вёл тонкий клиент через менеджер тестирования (скрипт <a href="{{repo}}/blob/main/scripts/website-screens.ts"><code>scripts/website-screens.ts</code></a>). Вывод линтера и стандарта — настоящий.</p>
</section>

<div class="link-row">
<a href="testing.html"><b>Тестирование →</b><span>.feature-сценарии и JSON-шаги в клиенте тестирования или Vanessa</span></a>
<a href="development.html"><b>Разработка →</b><span>.cf, .cfe, .dt, XML-исходники и расширения с резервной копией</span></a>
<a href="tools.html"><b>Все инструменты →</b><span>{{count.tools}} инструментов, одни и те же в MCP и CLI</span></a>
</div>

<div class="section">
<div class="section-head"><h2 id="how">Как это работает</h2><p>агент получает инструменты 1С вместо догадок</p></div>
<div class="split">
<div class="steps">
<div class="step"><div><h3 id="how-ask">Поставьте задачу словами</h3><p>«Добавь реквизит, загрузи в dev и проверь, что документ проводится». Навыки подсказывают агенту порядок работы.</p></div></div>
<div class="step"><div><h3 id="how-tools">Агент работает инструментами</h3><p>Правит XML и проверяет его, линтует модули, снимает резервную копию, загружает в базу, проходит сценарий в клиенте.</p></div></div>
<div class="step"><div><h3 id="how-evidence">Отчёт с доказательствами</h3><p>Каждый инструмент возвращает данные, ошибку с подсказкой и журнал команд с замаскированными паролями. Агент ссылается на них, а не на память.</p></div></div>
</div>
<div>

```json .v8-project.json — базы проекта
{
  "v8path": "C:\\Program Files\\1cv8\\8.3.27.1688\\bin",
  "databases": [
    { "id": "dev", "type": "file", "path": "C:\\Bases\\Dev", "user": "Администратор", "branches": ["dev", "feature/*"] }
  ],
  "default": "dev"
}
```

<div class="banner info">{{icon:info}}<p>Агент сам выбирает базу по <code>dbId</code>, псевдониму или ветке git. Пароли маскируются в журналах.</p></div>
</div>
</div>
</div>

<div class="section">
<div class="section-head"><h2 id="families">Группы инструментов</h2><p>один реестр для MCP и терминала</p></div>

{{family-cards}}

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
