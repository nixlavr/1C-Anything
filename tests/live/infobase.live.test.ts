import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { executeTool } from '../../src/contracts/index.js';
import { discover1CBinary } from '../../src/providers/platform/index.js';
import { writeFixtureConfig } from './fixture.js';

// Needs an installed and licensed 1C platform (DISPLAY=:N of an Xvfb server is enough on Linux).
const skip = discover1CBinary('designer') ? false : '1C platform is not installed';

async function call<T = Record<string, unknown>>(tool: string, input: Record<string, unknown>): Promise<T> {
  const env = await executeTool(tool, input);
  assert.ok(env.ok, `${tool}: ${JSON.stringify(env.error)}`);
  return env.data as T;
}

test('live cf / cfe / dt: extension lifecycle, backups and restore', { skip }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-ib-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ib = { ibConnection: `/F${join(dir, 'ib')}` };

  writeFixtureConfig(join(dir, 'cfg'));
  await call('db_create', { path: join(dir, 'ib') });
  await call('db_load_xml', { ...ib, inputDir: join(dir, 'cfg'), updateDb: true });
  await call('cfe_init', { outputDir: join(dir, 'ext'), name: 'Доработки', namePrefix: 'Др_' });

  // load the extension from XML: nothing to back up yet, the backup is skipped and says why
  const loaded = await call<{ exitCode: number; backup: { skipped?: string } }>('db_load_xml', {
    ...ib,
    inputDir: join(dir, 'ext'),
    extension: 'Доработки',
    updateDb: true,
    backupTo: join(dir, 'before.cfe'),
  });
  assert.equal(loaded.exitCode, 0);
  assert.match(loaded.backup.skipped ?? '', /not in the infobase/);
  assert.deepEqual(await call('db_ext_list', ib), ['Доработки']);

  const checked = await call<{ ok: boolean; checks: { check: string; ok: boolean }[] }>('db_ext_check', { ...ib, extension: 'Доработки' });
  assert.ok(checked.ok, JSON.stringify(checked));
  assert.deepEqual(checked.checks.map((c) => c.check), ['apply', 'modules']);

  // .cfe round trip: dump, delete, load back with a backup of the main configuration
  await call('db_dump_cf', { ...ib, outputPath: join(dir, 'ext.cfe'), extension: 'Доработки' });
  assert.ok(existsSync(join(dir, 'ext.cfe')));
  const deleted = await call<{ deleted: string[]; remaining: string[] }>('db_ext_delete', { ...ib, extension: 'Доработки' });
  assert.deepEqual([deleted.deleted, deleted.remaining], [['Доработки'], []]);
  const missing = await executeTool('db_ext_delete', { ...ib, extension: 'Доработки' });
  assert.equal(missing.error?.code, 'NOT_FOUND');
  const empty = await executeTool('db_ext_delete', { ...ib, extension: ' ' });
  assert.equal(empty.error?.code, 'INVALID_INPUT');
  await call('db_load_cf', { ...ib, inputPath: join(dir, 'ext.cfe'), extension: 'Доработки', updateDb: true });
  assert.deepEqual(await call('db_ext_list', ib), ['Доработки']);

  // .dt: dump, then restore over a changed infobase with a backup of the current state
  await call('db_dump_dt', { ...ib, outputPath: join(dir, 'full.dt') });
  await call('db_ext_delete', { ...ib, all: true });
  assert.deepEqual(await call('db_ext_list', ib), []);
  const restored = await call<{ exitCode: number; backup: { path?: string } }>('db_load_dt', {
    ...ib,
    inputPath: join(dir, 'full.dt'),
    backupTo: join(dir, 'before-restore.dt'),
  });
  assert.equal(restored.exitCode, 0);
  assert.ok(restored.backup.path && existsSync(restored.backup.path));
  assert.deepEqual(await call('db_ext_list', ib), ['Доработки']);

  const noBackup = await executeTool('db_load_dt', { ...ib, inputPath: join(dir, 'full.dt'), backupTo: join(dir, 'no-such-dir', 'x.dt') });
  assert.equal(noBackup.ok, false);
  assert.match(noBackup.error?.message ?? '', /Backup failed, nothing was loaded/);
});
