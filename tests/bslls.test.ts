import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { platformImage, resolveBslLs, summarizeBslReport } from '../src/providers/bslls/index.js';
import { deleteExtensions } from '../src/providers/platform/index.js';

test('bsl ls: release asset and executable per OS', () => {
  assert.deepEqual(platformImage('linux'), { asset: 'bsl-language-server_nix.zip', executable: 'bsl-language-server/bin/bsl-language-server' });
  assert.equal(platformImage('win32').asset, 'bsl-language-server_win.zip');
  assert.match(platformImage('darwin').executable, /\.app\/Contents\/MacOS\//);
});

test('bsl ls: report paths (relative or file:// URI), filters, severities and linked standards', () => {
  const src = '/work/src';
  const diag = (line: number, severity: unknown, code: unknown) => ({
    range: { start: { line, character: 4 }, end: { line } },
    severity,
    code,
    message: `m${line}`,
  });
  const raw = {
    fileinfos: [
      { path: pathToFileURL('/work/src/CommonModules/Общий/Ext/Module.bsl').href, diagnostics: [diag(9, 'Warning', 'UsingCancelParameter'), diag(2, 'Error', { left: 'ParseError' })] },
      { path: 'Catalogs/Товары/Ext/ObjectModule.bsl', diagnostics: [diag(0, 4, 'LineLength')] },
    ],
  };
  const all = summarizeBslReport(raw, src);
  assert.equal(all.files, 2);
  assert.equal(all.total, 3);
  assert.deepEqual(all.bySeverity, { Error: 1, Warning: 1, Hint: 1 });
  assert.deepEqual(all.diagnostics[0], {
    file: 'CommonModules/Общий/Ext/Module.bsl',
    line: 3,
    column: 5,
    endLine: 3,
    severity: 'Error',
    code: 'ParseError',
    message: 'm2',
    standards: ['std439:3'],
  });
  assert.deepEqual(all.diagnostics[1].standards, ['std686:1']);
  assert.deepEqual(all.byCode.find((c) => c.code === 'LineLength')?.standards, ['std456:6']);

  const one = summarizeBslReport(raw, src, { files: ['CommonModules/Общий'], minSeverity: 'Warning', maxDiagnostics: 1 });
  assert.deepEqual([one.files, one.total, one.diagnostics.length, one.truncated], [1, 2, 1, true]);
});

test('bsl ls: a missing explicit path is reported, not guessed', () => {
  const res = resolveBslLs('/nonexistent/bsl-language-server');
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.error.code, 'NOT_FOUND');
});

test('extensions: an empty name never reaches 1C (it would delete the first extension)', async () => {
  for (const extension of ['', '  ', undefined]) {
    const res = await deleteExtensions({ ibConnection: '/F/nonexistent', extension });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.error.code, 'INVALID_INPUT');
  }
  const both = await deleteExtensions({ ibConnection: '/F/nonexistent', extension: 'A', all: true });
  assert.equal(both.ok, false);
});
