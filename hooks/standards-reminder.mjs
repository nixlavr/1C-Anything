// standards-reminder.mjs — PreToolUse hook: before the first edit of a 1C module (.bsl) in a session,
// remind the model to follow the 1C development standards (skills/1c-standards). Before the first edit of
// each module in a session that adds a method interceptor (&Перед/&После/&Вместо/&ИзменениеИКонтроль),
// remind it to analyse the impact on the existing mechanism and warn the user (RULES.md, «Изменение
// существующих механизмов»).
//
// stdin: PreToolUse JSON { tool_name, tool_input, session_id, cwd, ... }.
// Non-blocking: emits hookSpecificOutput.additionalContext once per session.
// Switches: "standardsReminder": "off", "impactReminder": "off" in .v8-project.json. Never throws.

import { createHash } from 'node:crypto';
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

export const IMPACT_REMINDER = [
  '[1c-impact] This edit intercepts an existing method, so it changes a mechanism that already works in the configuration.',
  'Before applying it: find all callers and other interceptors of this method (db_dump_xml search, db_ext_list + cfe_scan),',
  'list what else it touches (other objects, БСП, exchanges/ОбменДанными.Загрузка, background jobs, other extensions, vendor updates),',
  'and prefer the narrowest option (overridable module std553, &Перед/&После over &Вместо, ПродолжитьВызов(), a condition limited to the task).',
  'If the vendor configuration would behave differently outside the task, STOP and warn the user (what changes, what it affects, risks, alternatives)',
  'and wait for explicit approval before changing anything. Report a section «Влияние на типовую» (RULES.md, «Изменение существующих механизмов»).',
].join(' ');

const INTERCEPTOR = /&(Перед|После|Вместо|ИзменениеИКонтроль)\s*\(/i;

function newText(input) {
  const ti = input.tool_input || {};
  const parts = [ti.new_string, ti.content];
  for (const list of [ti.edits, ti.file_edits]) {
    if (Array.isArray(list)) for (const e of list) parts.push(e?.new_string, e?.content);
  }
  return parts.filter((x) => typeof x === 'string').join('\n');
}

// Writes the once-per-session marker; returns false if it was already there.
function firstTime(dir, name, session) {
  const marker = join(dir, `1ca-${name}-${session}`);
  if (existsSync(marker)) return false;
  try {
    writeFileSync(marker, '');
  } catch {
    // throttling is best-effort
  }
  return true;
}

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
    const session = String(input.session_id || 'nosession').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const dir = opts.throttleDir || tmpdir();
    const context = [];
    if (getProjectSetting('standardsReminder', null, cwd, 'on') !== 'off' && firstTime(dir, 'standards', session)) {
      context.push(REMINDER);
    }
    if (
      getProjectSetting('impactReminder', null, cwd, 'on') !== 'off' &&
      INTERCEPTOR.test(newText(input)) &&
      firstTime(dir, `impact-${createHash('sha1').update(path).digest('hex').slice(0, 12)}`, session)
    ) {
      context.push(IMPACT_REMINDER);
    }
    if (context.length === 0) return empty;
    return {
      stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: context.join('\n\n') } }),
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
