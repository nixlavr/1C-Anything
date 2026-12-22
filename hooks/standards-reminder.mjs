// standards-reminder.mjs — PreToolUse hook: before the first edit of a 1C module (.bsl) in a session,
// remind the model to follow the 1C development standards (skills/1c-standards).
//
// stdin: PreToolUse JSON { tool_name, tool_input, session_id, cwd, ... }.
// Non-blocking: emits hookSpecificOutput.additionalContext once per session.
// Switch: "standardsReminder": "off" in .v8-project.json. Never throws.

import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getProjectSetting } from './common/project.mjs';

export const REMINDER = [
  '[1c-standards] You are changing 1C code. Follow the 1C development standards (skill 1c-standards, RULES.md; `1ca standards rules`).',
  'Key points: Russian names in CamelCase from domain terms; tabs, 120 chars; module areas (std455); comments for exported methods (std453);',
  'no commented-out or debug code (std456); queries: UPPERCASE keywords, aliases, multi-line, no queries in a loop, no joins with subqueries (std437, std436, std655);',
  'transactions: НачатьТранзакцию before Попытка, ЗафиксироватьТранзакцию last, ОтменитьТранзакцию + log + ВызватьИсключение (std783:1.3);',
  'ПередЗаписью/ПриЗаписи/ПередУдалением start with `Если ОбменДанными.Загрузка Тогда Возврат;` (std773); never `Отказ = Ложь` (std686);',
  'no modal calls (std703); minimal server calls (std487). Look up the standards for this change with standards_search / standards_get,',
  'and lint the changed modules afterwards with bsl_lint (`1ca bsl lint <src> --files <module>`).',
].join(' ');

function targetPath(input) {
  const ti = input.tool_input || {};
  if (typeof ti.file_path === 'string') return ti.file_path;
  if (Array.isArray(ti.file_edits) && typeof ti.file_edits[0]?.file_path === 'string') return ti.file_edits[0].file_path;
  return null;
}

// opts.throttleDir overrides the marker directory (tests). Returns {stdout, exitCode}.
export function processInput(input, opts = {}) {
  const empty = { stdout: '', exitCode: 0 };
  try {
    if (!['Edit', 'Write', 'MultiEdit'].includes(input.tool_name)) return empty;
    const path = targetPath(input);
    if (!path || !path.toLowerCase().endsWith('.bsl')) return empty;
    const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();
    if (getProjectSetting('standardsReminder', null, cwd, 'on') === 'off') return empty;
    const session = String(input.session_id || 'nosession').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const marker = join(opts.throttleDir || tmpdir(), `1ca-standards-${session}`);
    if (existsSync(marker)) return empty;
    try {
      writeFileSync(marker, '');
    } catch {
      // throttling is best-effort
    }
    return {
      stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: REMINDER } }),
      exitCode: 0,
    };
  } catch {
    return empty;
  }
}

if (process.argv[1]?.endsWith('standards-reminder.mjs')) {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  let input = {};
  try {
    const raw = Buffer.concat(chunks).toString('utf8');
    input = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    input = {};
  }
  const { stdout, exitCode } = processInput(input);
  if (stdout) process.stdout.write(stdout);
  process.exit(exitCode);
}
