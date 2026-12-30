#!/usr/bin/env node
// Builds the GitHub Pages site into website/_site and checks it.
//   node scripts/website.mjs build   — render pages (needs `npm run build`: the tool reference comes from dist/)
//   node scripts/website.mjs check   — internal links, anchors and assets of an already built site
//   node scripts/website.mjs         — both
// Pages are Markdown with front matter in website/pages; raw HTML passes through. Placeholders {{name}}
// are filled from the code (tool registry, Gherkin phrases, skills) so the site never drifts from it.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Marked, Renderer } from 'marked';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(repo, 'website');
const defaultOut = join(web, '_site');
const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
export const REPO_URL = 'https://github.com/nixlavr/1C-Anything';

// Navigation: the section panel of the shell. Order matters.
export const NAV = [
  { file: 'index.html', title: 'Главная', icon: 'home' },
  { file: 'install.html', title: 'Установка', icon: 'download' },
  { file: 'tools.html', title: 'Инструменты', icon: 'grid' },
  { file: 'testing.html', title: 'Тестирование', icon: 'check-doc' },
  { file: 'web.html', title: 'Живая база', icon: 'window' },
  { file: 'development.html', title: 'Разработка', icon: 'code' },
  { file: 'standards.html', title: 'Стандарты и линтер', icon: 'shield' },
  { file: 'skills.html', title: 'Навыки', icon: 'book' },
  { file: 'examples.html', title: 'Примеры', icon: 'flask' },
];

// Line icons, 24×24, stroke 1.7, round caps — the UI kit's icon grammar.
const ICONS = {
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  upload: '<path d="M12 16V5"/><path d="m7 10 5-5 5 5"/><path d="M5 20h14"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  'check-doc': '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="m9 14 2 2 4-4"/>',
  doc: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M7 6.5h.01M10 6.5h.01"/>',
  code: '<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m14 5-4 14"/>',
  shield: '<path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 2h13v-4"/>',
  flask: '<path d="M9 3h6"/><path d="M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21.5h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7 15h10"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  github: '<path d="M9 19c-4 1.3-4-2-6-2.5M15 21v-3.5a3 3 0 0 0-.8-2.3c2.7-.3 5.5-1.3 5.5-6a4.7 4.7 0 0 0-1.3-3.2 4.4 4.4 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.3 2.5 5.3 2.8 5.3 2.8a4.4 4.4 0 0 0-.1 3.2A4.7 4.7 0 0 0 3.9 9.2c0 4.7 2.8 5.7 5.5 6a3 3 0 0 0-.8 2.3V21"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
  warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  left: '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  right: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3"/><path d="M13 15h4"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
  database: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5.5 3.5-5.5 3.5z"/>',
  package: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5"/><path d="M12 12v9"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
};
export const icon = (name, cls = 'icon') =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.doc}</svg>`;

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- syntax highlighting (small, offline, enough for the snippets on the site) ----------

const GHERKIN_KW =
  /^(\s*)(#language:.*|Функционал:|Функциональность:|Контекст:|Предыстория:|Сценарий:|Структура сценария:|Примеры:|Дано|Когда|Тогда|И|Но|Также|Feature:|Scenario:|Background:|Given|When|Then|And|But)(?=\s|$)/;
const BSL_KW =
  /\b(Процедура|КонецПроцедуры|Функция|КонецФункции|Если|Тогда|ИначеЕсли|Иначе|КонецЕсли|Для|Каждого|Из|По|Пока|Цикл|КонецЦикла|Возврат|Перем|Экспорт|Знач|Новый|Попытка|Исключение|КонецПопытки|ВызватьИсключение|И|Или|Не|Истина|Ложь|Неопределено)\b/g;

function highlight(code, lang) {
  const lines = code.replace(/\n$/, '').split('\n');
  return lines
    .map((line) => {
      if (lang === 'bash' || lang === 'sh' || lang === 'shell') {
        const hash = line.search(/(^|\s)#/);
        const body = hash >= 0 ? line.slice(0, hash) : line;
        const comment = hash >= 0 ? line.slice(hash) : '';
        let html = escapeHtml(body).replace(/(&#39;[^]*?&#39;|&quot;[^]*?&quot;)/g, '<span class="tok-s">$1</span>');
        html = html.replace(/^(\s*)(1ca|npm|npx|node|git|export|cd)\b/, '$1<span class="tok-k">$2</span>');
        return html + (comment ? `<span class="tok-c">${escapeHtml(comment)}</span>` : '');
      }
      if (lang === 'json' || lang === 'jsonc') {
        return escapeHtml(line)
          .replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?/g, (_m, s, colon) =>
            colon ? `<span class="tok-k">${s}</span>${colon}` : `<span class="tok-s">${s}</span>`,
          )
          .replace(/(:\s*)(-?\d+(?:\.\d+)?|true|false|null)\b/g, '$1<span class="tok-n">$2</span>');
      }
      if (lang === 'gherkin' || lang === 'feature') {
        if (/^\s*#(?!language)/.test(line)) return `<span class="tok-c">${escapeHtml(line)}</span>`;
        const m = line.match(GHERKIN_KW);
        const head = m ? `${m[1]}<span class="tok-k">${escapeHtml(m[2])}</span>` : '';
        const rest = escapeHtml(m ? line.slice(m[0].length) : line)
          .replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;|&#39;[^]*?&#39;)/g, '<span class="tok-s">$1</span>')
          .replace(/(^\s*\|.*)/, '<span class="tok-p">$1</span>');
        return head + rest;
      }
      if (lang === 'bsl' || lang === '1c') {
        const cut = line.indexOf('//');
        const body = cut >= 0 ? line.slice(0, cut) : line;
        const comment = cut >= 0 ? line.slice(cut) : '';
        const html = escapeHtml(body)
          .replace(/(&quot;(?:[^&]|&(?!quot;))*?&quot;)/g, '<span class="tok-s">$1</span>')
          .replace(BSL_KW, '<span class="tok-k">$1</span>');
        return html + (comment ? `<span class="tok-c">${escapeHtml(comment)}</span>` : '');
      }
      return escapeHtml(line);
    })
    .join('\n');
}

const LANG_LABEL = { bash: 'Терминал', sh: 'Терминал', json: 'JSON', jsonc: 'JSON', gherkin: 'Gherkin', bsl: 'BSL', text: 'Текст', xml: 'XML' };

export function codeBlock(code, lang = 'text', title) {
  const label = title ?? LANG_LABEL[lang] ?? lang;
  return (
    `<div class="code"><div class="code-head">${icon(lang === 'bash' ? 'terminal' : 'doc')}<span>${escapeHtml(label)}</span>` +
    `<span class="spacer"></span><button class="btn quiet copy" type="button" data-copy>${icon('copy')}<span>Копировать</span></button></div>` +
    `<pre><code class="lang-${escapeHtml(lang)}">${highlight(code, lang)}</code></pre></div>`
  );
}

// ---------- Markdown ----------

const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');

function makeMarked(toc, prefix = '') {
  const marked = new Marked({ gfm: true });
  const used = new Set();
  marked.use({
    renderer: {
      code({ text, lang }) {
        const [language, ...rest] = (lang || 'text').split(/\s+/);
        return codeBlock(text, language, rest.length ? rest.join(' ') : undefined);
      },
      heading({ tokens, depth }) {
        let html = this.parser.parseInline(tokens);
        const explicit = html.match(/\s*\{#([\w-]+)\}$/);
        if (explicit) html = html.slice(0, explicit.index);
        let id = explicit ? prefix + explicit[1] : prefix + (slug(html) || `h${used.size}`);
        while (used.has(id)) id += '-';
        used.add(id);
        if (toc && (depth === 2 || depth === 3)) toc.push({ id, depth, text: html.replace(/<[^>]+>/g, '') });
        return `<h${depth} id="${id}">${html}</h${depth}>\n`;
      },
      table(token) {
        // marked's own table, wrapped so wide tables scroll inside their frame
        return `<div class="table-wrap">${Renderer.prototype.table.call(this, token)}</div>`;
      },
    },
  });
  return marked;
}

function frontMatter(text) {
  const source = text.replace(/\r\n/g, '\n'); // a Windows checkout may have CRLF
  const m = source.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return { meta: {}, body: source };
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: source.slice(m[0].length) };
}

// ---------- data from the code ----------

const FAMILY = {
  platform: { title: 'Платформа и ИБ', icon: 'database', note: 'Конфигуратор пакетно: базы, выгрузка и загрузка, .cf/.cfe/.dt, обработки, расширения' },
  xml: { title: 'XML-исходники', icon: 'code', note: 'Чтение, генерация и проверка выгрузки конфигурации без 1С' },
  web: { title: 'Веб-клиент', icon: 'window', note: 'Живая база в браузере: формы, поля, таблицы, снимки экрана' },
  vanessa: { title: 'Vanessa Automation', icon: 'play', note: 'Мост к живым MCP-инструментам Vanessa и Gherkin' },
  testclient: { title: 'Менеджер тестирования', icon: 'check-doc', note: 'Собственный TestManager → TestClient, .feature без Vanessa' },
  standards: { title: 'Стандарты', icon: 'shield', note: 'Тексты v8std, диагностики АПК и BSL LS офлайн' },
  bsl: { title: 'BSL Language Server', icon: 'layers', note: 'Установка из релизов, линтер, форматирование' },
};

async function loadCodeData() {
  const contracts = join(repo, 'dist/contracts/index.js');
  const feature = join(repo, 'dist/providers/testclient/feature.js');
  if (!existsSync(contracts) || !existsSync(feature)) {
    throw new Error('dist/ is missing: run `npm run build` before building the website.');
  }
  const { TOOL_REGISTRY } = await import(pathToFileURL(contracts).href);
  const { TEST_ACTIONS, SUPPORTED_STEP_PHRASES } = await import(pathToFileURL(feature).href);
  const tools = TOOL_REGISTRY.map((t) => ({
    name: t.name,
    family: t.family,
    description: t.description,
    kind: t.destructive ? 'destructive' : t.readOnly ? 'read' : 'write',
    params: Object.entries(t.inputShape ?? {}).map(([name, schema]) => ({ name, optional: schema.isOptional?.() ?? false })),
  }));
  for (const t of tools) if (!FAMILY[t.family]) throw new Error(`No website title for tool family "${t.family}"`);
  const skills = readdirSync(join(repo, 'skills'))
    .filter((d) => existsSync(join(repo, 'skills', d, 'SKILL.md')))
    .sort((a, b) => (a === '1c-anything' ? -1 : b === '1c-anything' ? 1 : a.localeCompare(b)))
    .map((dir) => {
      const { meta, body } = frontMatter(readFileSync(join(repo, 'skills', dir, 'SKILL.md'), 'utf8'));
      return { dir, name: meta.name ?? dir, description: meta.description ?? '', body };
    });
  return { tools, testActions: TEST_ACTIONS, phrases: SUPPORTED_STEP_PHRASES, skills };
}

const KIND = {
  read: '<span class="chip ok">Чтение</span>',
  write: '<span class="chip info">Изменяет</span>',
  destructive: '<span class="chip err">Опасный</span>',
};

// Connection parameters shared by every infobase tool: shown as one chip.
const CONNECTION = ['dbId', 'ibConnection', 'user', 'password', 'projectDir'];

function toolsTable(tools) {
  const families = Object.keys(FAMILY).filter((f) => tools.some((t) => t.family === f));
  const segment = (key, items) =>
    `<div class="segments" role="group" data-filter="${key}">` +
    items.map(([value, label], i) => `<button type="button" data-value="${value}" aria-pressed="${i === 0}">${label}</button>`).join('') +
    '</div>';
  const filters =
    '<div class="filters">' +
    segment('family', [['all', 'Все'], ...families.map((f) => [f, FAMILY[f].title])]) +
    segment('kind', [['all', 'Любые'], ['read', 'Чтение'], ['write', 'Изменяют'], ['destructive', 'Опасные']]) +
    `<span class="chip plain">Показано: <b data-shown>${tools.length}</b> из ${tools.length}</span></div>`;
  const rows = families
    .map((family) => {
      const list = tools.filter((t) => t.family === family);
      const head = `<tr class="grouprow" data-group="${family}"><td colspan="3">${icon(FAMILY[family].icon)} ${FAMILY[family].title} <span class="count grey">${list.length}</span></td></tr>`;
      return (
        head +
        list
          .map((t) => {
            const names = new Set(t.params.map((p) => p.name));
            const conn = CONNECTION.every((c) => names.has(c));
            const shown = t.params.filter((p) => !(conn && CONNECTION.includes(p.name)) && p.name !== 'timeoutMs');
            const params = (conn ? `<code class="param opt" title="${CONNECTION.join('? ')}?">база?</code>` : '') + shown
              .map((p) => `<code class="param${p.optional ? ' opt' : ''}">${escapeHtml(p.name)}${p.optional ? '?' : ''}</code>`)
              .join('');
            const text = `${t.name} ${t.description} ${t.params.map((p) => p.name).join(' ')} ${FAMILY[family].title}`.toLowerCase();
            return (
              `<tr id="${t.name}" data-family="${family}" data-kind="${t.kind}" data-text="${escapeHtml(text)}">` +
              `<td><span class="tool-name">${t.name}</span></td>` +
              `<td>${escapeHtml(t.description)}${params ? `<div>${params}</div>` : ''}</td><td>${KIND[t.kind]}</td></tr>`
            );
          })
          .join('')
      );
    })
    .join('');
  return (
    filters +
    `<div class="table-wrap"><table data-tools><thead><tr><th>Инструмент</th><th>Что делает · параметры (<code>?</code> — необязательный; <code>база?</code> — dbId, ibConnection, user, password, projectDir)</th><th>Вид</th></tr></thead><tbody>${rows}</tbody></table>` +
    '<div class="empty" data-empty hidden>Ничего не найдено. Сбросьте отбор или измените строку поиска.</div></div>'
  );
}

function familyCards(tools) {
  return (
    '<div class="cards">' +
    Object.entries(FAMILY)
      .map(([family, f]) => {
        const list = tools.filter((t) => t.family === family);
        if (!list.length) return '';
        const sample = list
          .slice(0, 4)
          .map((t) => `<code>${t.name}</code>`)
          .join('');
        return (
          `<a class="card" href="tools.html#${list[0].name}"><h3>${icon(f.icon)}${f.title} <span class="count grey">${list.length}</span></h3>` +
          `<p>${escapeHtml(f.note)}</p><div class="foot">${sample}</div></a>`
        );
      })
      .join('') +
    '</div>'
  );
}

function testActionsTable(actions) {
  return (
    '<div class="table-wrap"><table><thead><tr><th>Действие</th><th>Обязательные поля</th><th>Что делает</th></tr></thead><tbody>' +
    Object.entries(actions)
      .map(
        ([name, a]) =>
          `<tr><td><span class="tool-name">${name}</span></td><td>${a.required.map((r) => `<code>${escapeHtml(r)}</code>`).join(' ') || '—'}</td><td>${escapeHtml(a.description)}</td></tr>`,
      )
      .join('') +
    '</tbody></table></div>'
  );
}

function phrasesList(phrases) {
  return codeBlock(phrases.map((p) => `И ${p}`).join('\n'), 'gherkin', `Поддерживаемые фразы · ${phrases.length}`);
}

function skillsList(skills) {
  return skills
    .map((s, i) => {
      const toc = [];
      const html = makeMarked(toc, `${s.dir}-`).parse(s.body.replace(/^\s*#\s+.*\n/, ''));
      return (
        `<details class="skill" id="${s.dir}"${i === 0 ? ' open' : ''}><summary><b>${escapeHtml(s.name)}</b><span>${escapeHtml(s.description)}</span></summary>` +
        `<div class="skill-body prose">${html}<p><a href="${REPO_URL}/blob/main/skills/${s.dir}/SKILL.md">SKILL.md на GitHub</a></p></div></details>`
      );
    })
    .join('');
}

// ---------- layout ----------

function layout({ file, title, description, body, toc, wide, landing }) {
  const nav = NAV.map(
    (n) => `<a href="${n.file}"${n.file === file ? ' aria-current="page"' : ''}>${icon(n.icon)}${n.title}</a>`,
  ).join('');
  const index = NAV.findIndex((n) => n.file === file);
  const prev = NAV[index - 1];
  const next = NAV[index + 1];
  const pair =
    '<div class="nav-pair">' +
    (prev ? `<a href="${prev.file}" title="${prev.title}" aria-label="Назад: ${prev.title}">${icon('left')}</a>` : `<span class="off">${icon('left')}</span>`) +
    (next ? `<a href="${next.file}" title="${next.title}" aria-label="Вперёд: ${next.title}">${icon('right')}</a>` : `<span class="off">${icon('right')}</span>`) +
    '</div>';
  const aside =
    !wide && toc.length
      ? `<aside class="aside"><div class="aside-inner"><h2>На странице</h2><ul>${toc
          .map((h) => `<li class="${h.depth === 3 ? 'sub' : ''}"><a href="#${h.id}">${escapeHtml(h.text)}</a></li>`)
          .join('')}</ul>${next ? `<p class="note">Дальше: <a href="${next.file}">${next.title}</a></p>` : ''}</div></aside>`
      : '';
  const windows = NAV.filter((n) => n.file === 'index.html' || n.file === file)
    .map((n) => `<a href="${n.file}"${n.file === file ? ' aria-current="page"' : ''}>${icon(n.icon)}${n.file === 'index.html' ? 'Начальная страница' : n.title}</a>`)
    .join('');
  const pageTitle = file === 'index.html' ? `1C-Anything — ${title}` : `${title} · 1C-Anything`;
  return `<!DOCTYPE html>
<html lang="ru" data-theme="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(pageTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="assets/brand/favicon.png" type="image/png" sizes="64x64">
<link rel="apple-touch-icon" href="assets/brand/apple-touch-icon.png">
<link rel="preload" href="assets/fonts/golos-text-cyrillic.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="assets/site.css">
<script>try{const t=localStorage.getItem('1ca-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}</script>
</head>
<body>
<a class="skip" href="#main">К содержимому</a>
<header class="titlebar">
  <a class="logo" href="index.html" aria-label="1C-Anything — главная"><img src="assets/brand/icon.webp" width="32" height="32" alt=""></a>
  <a class="app-name" href="index.html">1C-Anything <span>· инструменты ИИ для 1С:Предприятия</span></a>
  <span class="spacer"></span>
  <form class="search" action="tools.html" role="search">${icon('search')}<input data-search name="q" type="search" placeholder="Поиск инструмента" aria-label="Поиск инструмента"><kbd>Ctrl+K</kbd></form>
  <button class="icon-btn" type="button" data-theme-toggle aria-label="Светлая тема">${icon('sun')}</button>
  <a class="icon-btn" href="${REPO_URL}" aria-label="Репозиторий на GitHub" title="Репозиторий на GitHub">${icon('github')}</a>
</header>
<nav class="sections" aria-label="Разделы">${nav}</nav>
<div class="sysline">${icon('info')}<span>Версия ${pkg.version}: исходники открыты, лицензия GPL-3.0. Нашли ошибку — <a href="${REPO_URL}/issues">создайте задачу</a>.</span></div>
<div class="shell${aside ? '' : ' wide'}${landing ? ' landing-shell' : ''}">
<main id="main"${landing ? ' class="landing"' : ''}>
${landing ? '' : `<div class="window-head">${pair}<h1>${escapeHtml(title)}</h1></div>`}
${body}
</main>
${aside}
</div>
<footer class="windows" aria-label="Открытые окна">${windows}<span class="meta"><span>Node.js ≥ 22 · 1С 8.3</span><a href="${REPO_URL}">GitHub</a></span></footer>
<script src="assets/site.js" defer></script>
</body>
</html>
`;
}

// ---------- build ----------

export async function build(out = defaultOut) {
  const data = await loadCodeData();
  const counts = {
    tools: data.tools.length,
    read: data.tools.filter((t) => t.kind === 'read').length,
    families: new Set(data.tools.map((t) => t.family)).size,
    skills: data.skills.length,
    phrases: data.phrases.length,
    actions: Object.keys(data.testActions).length,
    standards: JSON.parse(readFileSync(join(repo, 'data/standards/std.json'), 'utf8')).standards.length,
  };
  for (const [family] of Object.entries(FAMILY)) counts[`family.${family}`] = data.tools.filter((t) => t.family === family).length;
  const blocks = {
    'tools-table': () => toolsTable(data.tools),
    'family-cards': () => familyCards(data.tools),
    'test-actions': () => testActionsTable(data.testActions),
    'test-phrases': () => phrasesList(data.phrases),
    skills: () => skillsList(data.skills),
    repo: () => REPO_URL,
    version: () => pkg.version,
  };
  const fill = (text) =>
    text.replace(/\{\{([\w.:-]+)\}\}/g, (m, key) => {
      if (key.startsWith('icon:')) return icon(key.slice(5));
      if (key.startsWith('count.')) {
        const value = counts[key.slice(6)];
        if (value === undefined) throw new Error(`Unknown counter ${m}`);
        return String(value);
      }
      if (!blocks[key]) throw new Error(`Unknown placeholder ${m}`);
      return blocks[key]();
    });

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(join(web, 'assets'), join(out, 'assets'), { recursive: true });
  writeFileSync(join(out, '.nojekyll'), '');

  for (const entry of NAV) {
    const name = entry.file.replace(/\.html$/, '');
    const source = readFileSync(join(web, 'pages', `${name}.md`), 'utf8');
    const { meta, body } = frontMatter(source);
    const toc = [];
    // Placeholders become HTML blocks: keep them on their own lines so Markdown leaves them alone.
    const html = makeMarked(toc).parse(fill(body));
    writeFileSync(
      join(out, entry.file),
      layout({ file: entry.file, title: meta.title ?? entry.title, description: meta.description ?? '', body: html, toc, wide: meta.layout === 'wide' || meta.layout === 'landing', landing: meta.layout === 'landing' }),
    );
  }
  const notFound = layout({
    file: '404.html',
    title: 'Страница не найдена',
    description: 'Страница не найдена',
    body: `<div class="banner warn">${icon('warn')}<p>Такой страницы нет. Вернитесь на <a href="index.html">начальную страницу</a> или откройте <a href="tools.html">список инструментов</a>.</p></div>`,
    toc: [],
    wide: true,
  });
  // 404 is served from any depth: make its links absolute to the project site.
  writeFileSync(join(out, '404.html'), notFound.replace(/(href|src|action)="(?!https?:|#)([^"]+)"/g, '$1="/1C-Anything/$2"'));
  return { pages: NAV.length + 1, counts };
}

// ---------- check ----------

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

export function check(root = defaultOut) {
  if (!existsSync(join(root, 'index.html'))) return [`${root}: no index.html, build the site first`];
  const problems = [];
  const pages = walk(root).filter((f) => f.endsWith('.html'));
  const ids = new Map(
    pages.map((p) => [relative(root, p).split('\\').join('/'), new Set([...readFileSync(p, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))]),
  );
  for (const page of pages) {
    const rel = relative(root, page).split('\\').join('/');
    const html = readFileSync(page, 'utf8');
    if (!/^<!DOCTYPE html>/.test(html)) problems.push(`${rel}: missing doctype`);
    if (/\{\{[\w.-]+\}\}/.test(html)) problems.push(`${rel}: unfilled placeholder`);
    const seen = new Set();
    for (const [, id] of html.matchAll(/\sid="([^"]+)"/g)) {
      if (seen.has(id)) problems.push(`${rel}: duplicate id "${id}"`);
      seen.add(id);
    }
    if (rel === '404.html') continue;
    for (const [, attr, target] of html.matchAll(/\s(href|src|action)="([^"]*)"/g)) {
      if (/^(https?:|mailto:)/.test(target)) continue;
      if (!target) {
        problems.push(`${rel}: empty ${attr}`);
        continue;
      }
      const [pathPart, hash] = target.split('#');
      const file = pathPart ? posix.normalize(posix.join(posix.dirname(rel), pathPart.split('?')[0])) : rel;
      if (!existsSync(join(root, file))) {
        problems.push(`${rel}: broken ${attr} "${target}"`);
        continue;
      }
      if (hash && file.endsWith('.html') && !ids.get(file)?.has(decodeURIComponent(hash))) {
        problems.push(`${rel}: missing anchor "${target}"`);
      }
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2] ?? 'all';
  if (command === 'build' || command === 'all') {
    const result = await build();
    console.log(`website: ${result.pages} pages, ${result.counts.tools} tools → ${relative(repo, defaultOut)}`);
  }
  if (command === 'check' || command === 'all') {
    const problems = check();
    for (const p of problems) console.error(`  ${p}`);
    if (problems.length) {
      console.error(`website check: ${problems.length} problem(s)`);
      process.exit(1);
    }
    console.log('website check: links, anchors and assets OK');
  }
}
