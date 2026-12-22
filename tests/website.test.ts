import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { NAV, build, check, codeBlock } from '../scripts/website.mjs';

const root = join(import.meta.dirname, '..');

test('website: every section has a page source', () => {
  for (const entry of NAV) {
    const source = join(root, 'website/pages', entry.file.replace(/\.html$/, '.md'));
    assert.ok(existsSync(source), `missing ${source}`);
  }
});

test('website: code blocks are escaped and highlighted', () => {
  const html = codeBlock('1ca call x --input \'{"a":"<b>"}\' # note', 'bash');
  assert.match(html, /<span class="tok-k">1ca<\/span>/);
  assert.match(html, /<span class="tok-c"> # note<\/span>/);
  assert.ok(!html.includes('<b>'), 'raw HTML from the snippet must be escaped');
});

test('website: builds from the code and passes its own link check', { skip: !existsSync(join(root, 'dist/contracts/index.js')) && 'run npm run build first' }, async () => {
  const out = mkdtempSync(join(tmpdir(), '1ca-site-'));
  try {
    const result = await build(out);
    assert.equal(result.pages, NAV.length + 1);
    assert.deepEqual(check(out), []);
    const tools = readFileSync(join(out, 'tools.html'), 'utf8');
    assert.match(tools, /id="db_load_dt"/);
    assert.match(tools, new RegExp(`Показано: <b data-shown>${result.counts.tools}</b>`));

    writeFileSync(join(out, 'install.html'), readFileSync(join(out, 'install.html'), 'utf8').replace('</main>', '<a href="nope.html#x">x</a><a href="tools.html#no-such-tool">y</a></main>'));
    const problems = check(out);
    assert.ok(problems.some((p) => p.includes('broken href "nope.html#x"')));
    assert.ok(problems.some((p) => p.includes('missing anchor "tools.html#no-such-tool"')));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
