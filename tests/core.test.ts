import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildConnectionString,
  makeEnvelope,
  ok,
  parseIbConnection,
  redactCommandArgs,
} from '../src/domain/index.js';
import {
  discoverEnvironment,
  loadProjectConfig,
  resolveDatabase,
} from '../src/providers/platform/index.js';

test('domain: connection strings and redaction', () => {
  assert.equal(buildConnectionString({ id: 'dev', type: 'file', path: '/tmp/ib' }), '/F"/tmp/ib"');
  assert.equal(
    buildConnectionString({ id: 'srv', type: 'server', server: 'srv01', ref: 'App' }),
    '/S"srv01\\App"',
  );
  assert.deepEqual(parseIbConnection('/F"./build/ib"'), { type: 'file', path: './build/ib' });
  assert.deepEqual(parseIbConnection('/S"srv01\\MyDb"'), { type: 'server', server: 'srv01', ref: 'MyDb' });
  assert.deepEqual(redactCommandArgs(['DESIGNER', '/NAdmin', '/Psecret', '--password', 'abc']), [
    'DESIGNER',
    '/NAdmin',
    '/P***',
    '--password',
    '***',
  ]);
  const env = makeEnvelope('test_tool', 'config-loader', Date.now(), ok({ hello: 'world' }));
  assert.equal(env.ok, true);
  assert.equal(env.evidence.tool, 'test_tool');
  assert.equal(env.evidence.source, 'config-loader');
});

test('config-loader: parses .v8-project.json and resolves aliases', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-cfg-v8-'));
  try {
    writeFileSync(
      join(dir, '.v8-project.json'),
      JSON.stringify({
        default: 'dev',
        databases: [
          { id: 'dev', name: 'Разработка', type: 'file', path: '/tmp/dev', aliases: ['разработка'] },
        ],
      }),
      'utf8',
    );
    const res = loadProjectConfig(dir);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.value.format, 'v8-project');
    const db = resolveDatabase(res.value, 'разработка');
    assert.equal(db.ok, true);
    if (db.ok) assert.equal(db.value.id, 'dev');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('config-loader: parses vanessa-runner autumn-properties.json', () => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-cfg-vr-'));
  try {
    writeFileSync(
      join(dir, 'autumn-properties.json'),
      JSON.stringify({
        vrunner: {
          ibconnection: '/F./build/ib',
          v8version: '8.3.27',
          test: { vanessa: { 'mcp-port': 9988 } },
        },
      }),
      'utf8',
    );
    const res = loadProjectConfig(dir);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.value.format, 'autumn-properties');
    assert.equal(res.value.databases.length, 1);
    assert.equal(res.value.databases[0].type, 'file');
    assert.equal(res.value.vanessa?.port, 9988);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('discovery: returns valid platform environment report', () => {
  const env = discoverEnvironment();
  assert.equal(env.platform, process.platform);
  assert.ok(env.nodeVersion.startsWith('v'));
});
