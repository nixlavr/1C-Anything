import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { executeTool } from '../../src/contracts/index.js';
import { createInfobase, discover1CBinary, loadCf, loadXml } from '../../src/providers/platform/index.js';
import { startTestClient, stopTestClient } from '../../src/providers/testclient/index.js';
import { FIXTURE_USER, writeFixtureConfig } from './fixture.js';

// Optional: needs Vanessa Automation and the client_mcp extension, which are not bundled.
//   VA_EPF=/path/vanessa-automation-single.epf CLIENT_MCP_CFE=/path/client_mcp.cfe npm run test:live
const epfPath = process.env.VA_EPF;
const cfePath = process.env.CLIENT_MCP_CFE;
const skip = !discover1CBinary('thinClient')
  ? '1C platform is not installed'
  : !epfPath || !cfePath
    ? 'set VA_EPF and CLIENT_MCP_CFE to run'
    : false;
const port = 9874;

test('live Vanessa Automation over MCP: start, syntax check, run, results', { skip }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), '1ca-va-'));
  const ibConnection = `/F${join(dir, 'ib')}`;

  writeFixtureConfig(join(dir, 'cfg'));
  assert.ok((await createInfobase({ path: join(dir, 'ib') })).ok);
  assert.ok((await loadXml({ ibConnection, inputDir: join(dir, 'cfg'), updateDb: true })).ok);
  const ext = await loadCf({ ibConnection, inputPath: cfePath!, extension: 'client_mcp', updateDb: true });
  assert.ok(ext.ok && ext.value.exitCode === 0, JSON.stringify(ext));
  // The first session creates the test user and turns off safe mode of client_mcp (see the fixture).
  for (const user of [undefined, FIXTURE_USER]) {
    const session = await startTestClient({ ibConnection, user });
    assert.ok(session.ok, JSON.stringify(session));
    await new Promise((r) => setTimeout(r, 3000));
    await stopTestClient(session.value.port);
  }

  const target = { ibConnection, user: FIXTURE_USER, port };
  const started = await executeTool('va_start', { ...target, epfPath: resolve(epfPath!), startTimeoutSec: 120 });
  assert.ok(started.ok, JSON.stringify(started.error));
  // Vanessa starts its own TestClient: stop every process that works with this test's infobase.
  t.after(() => {
    for (const entry of readdirSync('/proc').filter((p) => /^\d+$/.test(p))) {
      try {
        if (readFileSync(`/proc/${entry}/cmdline`, 'utf8').includes(dir)) process.kill(Number(entry), 'SIGTERM');
      } catch {
        // the process is gone or belongs to another user
      }
    }
  });
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const feature = resolve('examples/testclient/reports.feature');
  const syntax = await executeTool('va_call_tool', { toolName: 'check_syntax', arguments: { filePath: feature }, port });
  assert.ok(syntax.ok, JSON.stringify(syntax.error));
  assert.match((syntax.data as { text: string }).text, /Синтаксис корректен: да/);

  const run = await executeTool('va_run_feature', { featurePath: feature, port, timeoutMs: 120_000 });
  assert.ok(run.ok, JSON.stringify(run.error));
  const { results, isRunning } = run.data as { isRunning: boolean; results: { status: string } };
  assert.equal(isRunning, false);
  assert.equal(results.status, 'success', JSON.stringify(results));
});
