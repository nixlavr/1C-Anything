import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, test } from 'node:test';
import { executeTool } from '../src/contracts/index.js';
import { connectionArg } from '../src/providers/platform/infobase.js';
import {
  type ManagerSession,
  cacheDir,
  findManagerSession,
  managerCredentials,
  openManager,
  sendToManager,
  stopManager,
} from '../src/providers/testclient/index.js';

// The manager is played by a small Node process that speaks the same file protocol as the 1C form.
const FAKE_MANAGER = `
const fs = require('node:fs'), path = require('node:path');
const dir = process.argv[1];
let n = 1;
const write = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
setInterval(() => {
  const file = path.join(dir, 'request-' + n + '.json');
  if (!fs.existsSync(file)) return;
  const request = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (request.stop) process.exit(0);
  const steps = (request.scenarios[0]?.steps ?? []).map((s, i) => ({ index: i + 1, action: s.action, status: 'passed', data: { n, value: s.value } }));
  const report = { ok: false, connected: true, completed: false, scenarios: [{ name: '', steps }] };
  write('response-' + n + '.json', report);
  if (steps[0]?.action === 'hang') { n = -1; return; }
  if (steps[0]?.action === 'exit') process.exit(1);
  write('response-' + n + '.json', { ...report, ok: true, completed: true, finished: true });
  n++;
}, 10);
`;

const PORT = 48999;
const savedCache = process.env.XDG_CACHE_HOME;
const cache = mkdtempSync(join(tmpdir(), '1ca-manager-'));
process.env.XDG_CACHE_HOME = cache;

let child: ChildProcess;
let session: ManagerSession;

beforeEach(() => {
  const dir = mkdtempSync(join(cacheDir('sessions'), `${PORT}-`));
  child = spawn(process.execPath, ['-e', FAKE_MANAGER, dir, '/TESTMANAGER'], { stdio: 'ignore' });
  session = { pid: child.pid as number, port: PORT, startedAt: new Date().toISOString(), dir, epfPath: '' };
  writeFileSync(join(cacheDir('managers'), `${PORT}.json`), JSON.stringify(session));
});
afterEach(() => {
  child.kill('SIGKILL');
  rmSync(session.dir, { recursive: true, force: true, maxRetries: 10 });
});
after(() => {
  if (savedCache === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = savedCache;
  rmSync(cache, { recursive: true, force: true, maxRetries: 10 });
});

const step = (action: string, value?: string) => [{ steps: [{ action, value }] }];

test('manager: parallel calls share one process and each gets its own answer', async () => {
  const values = Array.from({ length: 12 }, (_, i) => `v${i}`);
  const results = await Promise.all(values.map((value) => sendToManager(session, step('fill', value), 10_000)));
  const answers = results.map((r) => {
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal('finished' in r.value, false);
    return r.value.scenarios[0].steps[0].data as { n: number; value: string };
  });
  assert.deepEqual(answers.map((a) => a.value), values);
  assert.equal(new Set(answers.map((a) => a.n)).size, values.length);
  assert.equal(findManagerSession(PORT)?.pid, child.pid);

  // Typed values do not stay on disk.
  const left = readdirSync(session.dir).map((f) => readFileSync(join(session.dir, f), 'utf8')).join('');
  assert.doesNotMatch(left, /"v\d+"/);
});

test('manager: a hanging plan is interrupted and the finished steps are reported', async () => {
  const res = await sendToManager(session, step('hang'), 300);
  assert.equal(!res.ok && res.error.code, 'TIMEOUT');
  assert.match(JSON.stringify(res), /"action":"hang"/);
  assert.equal(findManagerSession(PORT), undefined);
});

test('manager: waiting behind another call does not kill that call', async () => {
  const busy = sendToManager(session, step('hang'), 1500);
  await new Promise((r) => setTimeout(r, 300));
  const queued = await sendToManager(session, step('fill', 'x'), 200);
  assert.match(!queued.ok ? queued.error.message : '', /busy with another call/);
  assert.equal(findManagerSession(PORT)?.pid, child.pid);
  await busy;
});

test('manager: a closed manager is reported and its record is dropped', async () => {
  const res = await sendToManager(session, step('exit'), 10_000);
  assert.match(!res.ok ? res.error.message : '', /was closed before the plan finished/);
  assert.equal(findManagerSession(PORT), undefined);
  assert.equal(existsSync(session.dir), false);
});

test('manager: tc_status shows it, tc_stop ends it even when the client is not ours', async () => {
  const status = await executeTool('tc_status', {});
  assert.deepEqual((status.data as { managers: { port: number }[] }).managers.map((m) => m.port), [PORT]);
  const stopped = await executeTool('tc_stop', { port: PORT });
  assert.deepEqual(stopped.data, { port: PORT, stopped: false, managerStopped: true });
  assert.equal((await executeTool('tc_stop', { port: PORT })).error?.code, 'NOT_FOUND');
});

test('manager: a record from before the last boot is not trusted', () => {
  writeFileSync(join(cacheDir('managers'), `${PORT}.json`), JSON.stringify({ ...session, startedAt: '2001-01-01T00:00:00.000Z' }));
  assert.equal(findManagerSession(PORT), undefined);
  assert.equal(child.exitCode, null, 'a foreign process with the same pid must stay alive');
});

test('manager: an outdated manager is stopped before a new one is started', async () => {
  // The fake record has another EPF; without an infobase the new start fails after the old manager is gone.
  mkdirSync(cacheDir('epf'), { recursive: true });
  const res = await openManager({ v8path: join(cache, 'no-platform') }, PORT);
  assert.equal(res.ok, false);
  assert.equal(findManagerSession(PORT), undefined);
  await stopManager(session);
});

test('platform: the connection argument carries no quotes', () => {
  assert.equal(connectionArg('/F"D:\\My bases\\ib"'), '/FD:\\My bases\\ib');
  assert.equal(connectionArg('/S"srv\\ref"'), '/Ssrv\\ref');
  assert.equal(connectionArg('/F/tmp/ib'), '/F/tmp/ib');
  assert.equal(connectionArg('/IBConnectionString"File=\'x\';"'), '/IBConnectionString"File=\'x\';"');
});

test('manager credentials: another user never gets the password of the client user', () => {
  const db = { id: 'dev', type: 'file' as const, path: 'ib', user: 'Admin', password: 'db-pass' };
  assert.deepEqual(managerCredentials({ user: 'A', password: 'p' }), { user: 'A', password: 'p' });
  assert.deepEqual(managerCredentials({ user: 'A', password: 'p', managerUser: 'B' }), { user: 'B', password: '' });
  assert.deepEqual(managerCredentials({ user: 'A', password: 'p', managerUser: 'B', managerPassword: 'q' }), { user: 'B', password: 'q' });
  assert.deepEqual(managerCredentials({ db, user: 'A', password: 'p', managerUser: 'Admin' }), { user: 'Admin', password: 'db-pass' });
});
