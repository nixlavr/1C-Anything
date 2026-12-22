#!/usr/bin/env node
// Imports the 1C development standards from a v8std checkout (https://github.com/zeegin/v8std, CC0-1.0)
// into data/standards/std.json.
//
//   node scripts/import-v8std.mjs [path-to-v8std]   (default: revence/v8std)
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? 'revence/v8std');
const out = resolve('data/standards/std.json');

/** Section path of every std page, from the site navigation in zensical.toml. */
function readNav() {
  const sections = new Map();
  let path = [];
  let group = null;
  const strings = (line) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`));
  for (const line of readFileSync(join(root, 'zensical.toml'), 'utf8').split('\n')) {
    if (line.startsWith('[[project.nav')) {
      path = strings(line);
      group = null;
      continue;
    }
    if (path.length === 0) continue;
    const s = strings(line);
    if (/^"[^=]+" = \[$/.test(line.trim())) group = s[0];
    else if (line.trim() === ']') group = null;
    const file = s.find((x) => /^std\/\d+\.md$/.test(x));
    if (!file) continue;
    const id = file.slice(4, -3);
    if (!sections.has(id)) sections.set(id, group ? [...path, group] : path);
  }
  return sections;
}

const DIAGNOSTIC = /<a class="diagnostic-chip"[^>]*>([^<]+)<\/a>/g;
const FIX = /<a class="diagnostic-chip diagnostic-chip--fix"[^>]*>([^<]+)<\/a>/g;
const ADMONITION = /^(\s*)[!?]{3}\+? (\w+)(?: "([^"]*)")?\s*$/;

/** Admonition bodies are indented by four spaces per level: turn them into plain paragraphs. */
function dedentAdmonitions(text) {
  const stack = [];
  return text
    .split('\n')
    .map((line) => {
      const indent = line.match(/^ */)[0].length;
      if (line.trim()) while (stack.length && indent <= stack.at(-1)) stack.pop();
      const strip = Math.min(stack.length * 4, indent);
      const admonition = line.match(ADMONITION);
      if (admonition) stack.push(indent);
      return line.slice(strip);
    })
    .join('\n');
}

function clean(text) {
  return dedentAdmonitions(text)
    .replace(/<!-- (?:diagnostic|fix)-backlinks:start[\s\S]*?(?:diagnostic|fix)-backlinks:end[^>]*-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[рисунок]')
    .replace(new RegExp(ADMONITION.source, 'gm'), (_, indent, type, title) => `${indent}**${title || type}:**`)
    .replace(/`#!\w+ /g, '`')
    .replace(/^(\s*```\w*)[ \t]+(?:hl_lines|linenums|title)=.*$/gm, '$1')
    .replace(/:(?:fontawesome|material|octicons|simple)-[\w-]+:(?:\{[^}]*\})?\s*/g, '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/?(?:span|div|b|code)[^>]*>/g, '')
    .replace(/\[([^\]]+)\]\((?:\.\.\/(?:\.\.\/)?std\/)?(\d+)\.md(?:#[^)]*)?\)/g, '$1 (std$2)')
    .replace(/\[([^\]]+)\]\(\.\.\/[^)]*\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parse(id, markdown) {
  const lines = markdown
    .replace(/\r\n/g, '\n')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .split('\n');
  const title = (lines.find((l) => l.startsWith('# ')) ?? `# std${id}`).slice(2).trim();
  const parts = [{ n: '', lines: [] }];
  for (const line of lines) {
    if (line.startsWith('###### #std') || line.startsWith('# ')) continue;
    const heading = line.match(/^#{2,6} (.+?)\s*$/);
    if (heading && /^\d+(?:\.\d+)*(?:\.[А-ЯA-Z])?\.?$/.test(heading[1])) {
      parts.push({ n: heading[1].replace(/\.$/, ''), lines: [] });
    } else if (heading && /^(См\. также|Источники?)$/.test(heading[1])) {
      parts.push({ n: heading[1], lines: [], skip: true });
    } else {
      parts.at(-1).lines.push(line);
    }
  }
  const clauses = [];
  let intro = '';
  for (const part of parts) {
    if (part.skip) continue;
    const raw = part.lines.join('\n');
    const diagnostics = [...new Set([...raw.matchAll(DIAGNOSTIC)].map((m) => m[1]))];
    const fixes = [...new Set([...raw.matchAll(FIX)].map((m) => m[1]))];
    const text = clean(raw);
    const extra = { ...(diagnostics.length ? { diagnostics } : {}), ...(fixes.length ? { fixes } : {}) };
    if (!part.n) intro = text;
    else if (text) clauses.push({ n: part.n, text, ...extra });
  }
  const deprecated = /\*\*Устаревший стандарт:\*\*/.test(clean(markdown));
  return { id, title, intro, clauses, deprecated };
}

const nav = readNav();
const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const standards = readdirSync(join(root, 'docs', 'std'))
  .filter((f) => /^\d+\.md$/.test(f))
  .map((f) => parse(f.slice(0, -3), readFileSync(join(root, 'docs', 'std', f), 'utf8')))
  .map((s) => ({
    ...s,
    section: nav.get(s.id)?.filter((p) => p !== 'Стандарты') ?? [],
    url: `https://v8std.ru/std/${s.id}/`,
    its: `https://its.1c.ru/db/v8std#content:${s.id}:hdoc`,
  }))
  .sort((a, b) => Number(a.id) - Number(b.id));

const missing = standards.filter((s) => s.section.length === 0).map((s) => s.id);
if (missing.length) console.warn(`not in the navigation: ${missing.join(', ')}`);

writeFileSync(
  out,
  `${JSON.stringify(
    {
      version: 1,
      source: {
        repository: 'https://github.com/zeegin/v8std',
        revision,
        license: 'CC0-1.0',
        site: 'https://v8std.ru',
        original: 'https://its.1c.ru/db/v8std',
      },
      standards,
    },
    null,
    1,
  )}\n`,
);
console.log(`${standards.length} standards, ${standards.reduce((n, s) => n + s.clauses.length, 0)} clauses → ${out}`);
