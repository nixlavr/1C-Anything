import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { type DatabaseConfig, type Result, err, ok } from '../../domain/index.js';
import { runEnterprise } from '../platform/infobase.js';
import { findScenarioLine } from './gherkin.js';

export const VANESSA_KNOWN_MCP_TOOLS = [
  'activate_process_os',
  'close_test_client',
  'execute_form_actions',
  'find_form_elements',
  'frequently_used_steps',
  'get_active_form_element',
  'get_active_window_data',
  'get_data_from_knowledge_base',
  'get_editor_state',
  'get_environment_data',
  'get_event_log_manager',
  'get_event_log_test_client',
  'get_extension_list',
  'get_form_analysis',
  'get_form_element_data',
  'get_form_element_steps',
  'get_info_about_line_scenario',
  'get_object_attributes',
  'get_process_list_os',
  'get_table_data',
  'get_test_results',
  'get_vanessa_automation_state',
  'get_window_list_os',
  'get_window_list_testclient',
  'get_window_screenshot_os',
  'input_text_to_active_field',
  'manage_app',
  'manage_breakpoints',
  'manage_clipboard',
  'manage_command_interface',
  'manage_editor',
  'manage_form_elements',
  'manage_test_client',
  'manage_test_client_profiles',
  'manage_uiautomation',
  'manage_variables',
  'save_table_document_to_file',
  'search_for_steps_by_keywords',
  'select_scenario',
  'select_step',
  'speak_text',
  'user_actions_recording',
  'voice_notification',
  'window_management',
] as const;

export interface VanessaMcpEndpoint {
  readonly host?: string;
  readonly port?: number;
  readonly timeoutMs?: number;
}

const sessionCache = new Map<string, string>();
let rpcCounter = 0;

function endpointUrl(ep: VanessaMcpEndpoint): string {
  const host = ep.host ?? '127.0.0.1';
  const port = ep.port ?? 9874;
  return `http://${host}:${port}/mcp`;
}

function parseJsonRpcResponse(body: string): Result<Record<string, unknown>> {
  const lines = body.split(/\r?\n/);
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (line.startsWith('data:')) {
      line = line.slice(5).trim();
    }
    if (!line.startsWith('{')) continue;
    try {
      const msg = JSON.parse(line) as Record<string, unknown>;
      if (msg.error && typeof msg.error === 'object') {
        const e = msg.error as { message?: string; code?: unknown };
        return err('VANESSA_ERROR', `Vanessa MCP error: ${e.message ?? JSON.stringify(e)}`, {
          details: { rpcError: e },
        });
      }
      if (msg.result && typeof msg.result === 'object') {
        return ok(msg.result as Record<string, unknown>);
      }
    } catch {
      continue;
    }
  }
  return err('VANESSA_ERROR', 'Vanessa MCP server returned a response without JSON-RPC result.');
}

async function sendRpc(
  ep: VanessaMcpEndpoint,
  method: string,
  params?: Record<string, unknown>,
  sessionId?: string,
): Promise<Result<{ result?: Record<string, unknown>; sessionId?: string }>> {
  const url = endpointUrl(ep);
  const payload: Record<string, unknown> = {
    jsonrpc: '2.0',
    method,
  };
  if (params !== undefined) {
    rpcCounter += 1;
    payload.id = rpcCounter;
    payload.params = params;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (sessionId) {
    headers['mcp-session-id'] = sessionId;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ep.timeoutMs ?? 60_000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await response.text();
    const newSessionId = response.headers.get('mcp-session-id') ?? sessionId;
    if (!response.ok) {
      return err('VANESSA_ERROR', `Vanessa MCP HTTP ${response.status}: ${text}`, {
        details: { url, status: response.status },
      });
    }
    if (params === undefined) {
      return ok({ sessionId: newSessionId });
    }
    const parsed = parseJsonRpcResponse(text);
    if (!parsed.ok) return parsed;
    return ok({ result: parsed.value, sessionId: newSessionId });
  } catch (cause) {
    return err('VANESSA_ERROR', `Vanessa MCP server unreachable at ${url}`, {
      remediation:
        'Start Vanessa Automation with va_start (requires client_mcp extension in the infobase and vanessa-automation-single.epf).',
      cause,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function ensureSession(ep: VanessaMcpEndpoint): Promise<Result<string | undefined>> {
  const url = endpointUrl(ep);
  const existing = sessionCache.get(url);
  if (existing) return ok(existing);

  const initRes = await sendRpc(ep, 'initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: '1c-anything', version: '0.1.0' },
  });
  if (!initRes.ok) return initRes;

  const sid = initRes.value.sessionId;
  await sendRpc(ep, 'notifications/initialized', undefined, sid);
  if (sid) sessionCache.set(url, sid);
  return ok(sid);
}

export async function callVanessaMcpTool(
  ep: VanessaMcpEndpoint,
  toolName: string,
  args: Record<string, unknown> = {},
): Promise<Result<{ readonly text: string; readonly json?: unknown; readonly raw: Record<string, unknown> }>> {
  const sidRes = await ensureSession(ep);
  if (!sidRes.ok) return sidRes;

  const res = await sendRpc(
    ep,
    'tools/call',
    { name: toolName, arguments: args },
    sidRes.value,
  );
  if (!res.ok) {
    sessionCache.delete(endpointUrl(ep));
    return res;
  }

  const result = res.value.result ?? {};
  const content = Array.isArray(result.content) ? result.content : [];
  const textParts = content
    .filter((c): c is { type: string; text: string } => typeof c === 'object' && c !== null && (c as { type?: string }).type === 'text')
    .map((c) => c.text);
  const text = textParts.join('\n');

  if (result.isError === true) {
    return err('VANESSA_ERROR', `Vanessa MCP tool "${toolName}" failed: ${text}`);
  }

  let json: unknown;
  try {
    if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
      json = JSON.parse(text);
    }
  } catch {
    json = undefined;
  }

  return ok({ text, json, raw: result });
}

export async function getVanessaStatus(ep: VanessaMcpEndpoint, runId?: string): Promise<Result<Record<string, unknown>>> {
  const stateRes = await callVanessaMcpTool(ep, 'get_vanessa_automation_state', { format: 'json' });
  if (!stateRes.ok) return stateRes;
  const state = (stateRes.value.json ?? {}) as Record<string, unknown>;
  const currentRunId = state.runId as string | undefined;

  if (runId && currentRunId !== runId) {
    return err('VANESSA_ERROR', `Run ${runId} is not the latest run in session (latest: ${currentRunId ?? 'none'}).`);
  }

  const resultsRes = await callVanessaMcpTool(ep, 'get_test_results', { format: 'json' });
  const results = resultsRes.ok ? resultsRes.value.json ?? resultsRes.value.text : undefined;

  return ok({
    endpoint: endpointUrl(ep),
    runId: currentRunId,
    isRunning: state.isRunning === true,
    state,
    results,
  });
}

export async function startVanessaSession(options: {
  readonly epfPath: string;
  readonly db?: DatabaseConfig;
  readonly ibConnection?: string;
  readonly user?: string;
  readonly password?: string;
  readonly v8path?: string;
  readonly settingsPath?: string;
  readonly host?: string;
  readonly port?: number;
  readonly startTimeoutSec?: number;
}): Promise<Result<{ readonly endpoint: string; readonly alreadyRunning: boolean; readonly pid?: number }>> {
  const ep: VanessaMcpEndpoint = { host: options.host ?? '127.0.0.1', port: options.port ?? 9874, timeoutMs: 5000 };
  const url = endpointUrl(ep);

  const probe = await callVanessaMcpTool(ep, 'get_vanessa_automation_state', { format: 'json' });
  if (probe.ok) {
    return ok({ endpoint: url, alreadyRunning: true });
  }

  const epfAbs = resolve(options.epfPath);
  if (!existsSync(epfAbs)) {
    return err('NOT_FOUND', `Vanessa Automation EPF not found: ${epfAbs}`, {
      remediation: 'Provide path to vanessa-automation-single.epf via epfPath or VRUNNER_VANESSA_AUTOMATION_PATH.',
    });
  }

  const launchKeys = ['runMcp', `mcpPort=${ep.port}`];
  if (options.settingsPath) {
    launchKeys.push(`VBParams=${resolve(options.settingsPath)}`);
  }

  const spawnRes = await runEnterprise({
    db: options.db,
    ibConnection: options.ibConnection,
    user: options.user,
    password: options.password,
    v8path: options.v8path,
    execute: epfAbs,
    params: launchKeys.join(';'),
    testManager: true,
    detach: true,
  });
  if (!spawnRes.ok) return spawnRes;

  const deadline = Date.now() + (options.startTimeoutSec ?? 120) * 1000;
  let lastError = 'no response';
  while (Date.now() < deadline) {
    const ready = await callVanessaMcpTool(ep, 'get_vanessa_automation_state', { format: 'json' });
    if (ready.ok) {
      return ok({ endpoint: url, alreadyRunning: false, pid: spawnRes.value.pid });
    }
    lastError = ready.error.message;
    await new Promise((r) => setTimeout(r, 1500));
  }

  return err('TIMEOUT', `Vanessa Automation did not become ready at ${url}: ${lastError}`, {
    remediation: 'Check that the infobase has the client_mcp extension installed and active.',
  });
}

export async function runVanessaFeature(
  ep: VanessaMcpEndpoint,
  options: { readonly featurePath: string; readonly scenario?: string; readonly wait?: boolean; readonly timeoutMs?: number },
): Promise<Result<Record<string, unknown>>> {
  const absFeature = resolve(options.featurePath);
  if (!existsSync(absFeature)) {
    return err('NOT_FOUND', `Feature file not found: ${absFeature}`);
  }

  const args: Record<string, unknown> = {
    filePath: absFeature,
    wait: false,
  };

  if (options.scenario) {
    const lineRes = findScenarioLine(absFeature, options.scenario);
    if (!lineRes.ok) return lineRes;
    args.mode = 'reloadAndRunFromLine';
    args.lineNumber = lineRes.value;
  } else {
    args.mode = 'reloadAndRun';
  }

  const runRes = await callVanessaMcpTool(ep, 'run_scenario', args);
  if (!runRes.ok) return runRes;

  const uuidMatch = runRes.value.text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i);
  if (!uuidMatch) {
    return err('VANESSA_ERROR', `Vanessa Automation did not return a runId: ${runRes.value.text}`);
  }
  const runId = uuidMatch[0];

  if (options.wait === false) {
    return ok({ runId, isRunning: true });
  }

  const deadline = Date.now() + (options.timeoutMs ?? 300_000);
  while (Date.now() < deadline) {
    const statusRes = await getVanessaStatus(ep, runId);
    if (!statusRes.ok) return statusRes;
    if (statusRes.value.isRunning !== true) {
      return ok(statusRes.value);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  return err('TIMEOUT', `Vanessa run ${runId} did not finish within timeout.`, { details: { runId } });
}

export async function stopVanessaScenario(ep: VanessaMcpEndpoint): Promise<Result<string>> {
  const res = await callVanessaMcpTool(ep, 'stop_scenario');
  if (!res.ok) return res;
  return ok(res.value.text);
}
