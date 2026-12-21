import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Result, err, ok } from '../../domain/index.js';

export interface GherkinStep {
  readonly line: number;
  readonly keyword: string;
  readonly text: string;
  /** Data table under the step: rows of unquoted cells, header first. */
  readonly table?: readonly (readonly string[])[];
}

export interface GherkinScenario {
  readonly line: number;
  readonly name: string;
  readonly tags: readonly string[];
  readonly steps: readonly GherkinStep[];
}

export interface ParsedFeature {
  readonly language: string;
  readonly tags: readonly string[];
  readonly name: string;
  readonly filePath?: string;
  readonly background?: readonly GherkinStep[];
  readonly scenarios: readonly GherkinScenario[];
  readonly lineCount: number;
  /** Non-empty lines inside scenarios that are not valid steps. Runners must not ignore them silently. */
  readonly unparsed?: readonly { readonly line: number; readonly text: string }[];
}

function parseTableRow(line: string): string[] {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim().replace(/^(['"])(.*)\1$/, '$2'));
}

function substitute(text: string, values: Record<string, string>): string {
  return text.replace(/<([^<>]+)>/g, (whole, name: string) => values[name.trim()] ?? whole);
}

function expandOutline(scenario: GherkinScenario, examples: readonly (readonly string[])[]): GherkinScenario[] {
  const [header, ...rows] = examples;
  return rows.map((row, idx) => {
    const values = Object.fromEntries(header.map((name, col) => [name, row[col] ?? '']));
    return {
      ...scenario,
      name: `${substitute(scenario.name, values)} #${idx + 1}`,
      steps: scenario.steps.map((step) => ({
        ...step,
        text: substitute(step.text, values),
        ...(step.table ? { table: step.table.map((cells) => cells.map((cell) => substitute(cell, values))) } : {}),
      })),
    };
  });
}

const FEATURE_RE = /^(?:Функционал|Функция|Feature)\s*:\s*(.*)$/i;
const BACKGROUND_RE = /^(?:Контекст|Предыстория|Background)\s*:/i;
const SCENARIO_RE = /^(?:Сценарий|Структура сценария|Scenario|Scenario Outline)\s*:\s*(.*)$/i;
const EXAMPLES_RE = /^(?:Примеры|Examples)\s*:/i;
const STEP_RE = /^(Дано|Когда|Тогда|И|Но|Допустим|К тому же|Также|Затем|Пусть|Если|Given|When|Then|And|But|\*)\s+(.*)$/i;
const LANG_RE = /^#\s*language\s*:\s*([a-zA-Z-]+)\s*$/i;

export function parseGherkinText(content: string, filePath?: string): Result<ParsedFeature> {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  let language = 'ru';
  let featureName = '';
  const featureTags: string[] = [];
  let pendingTags: string[] = [];
  let inBackground = false;
  let background: GherkinStep[] | undefined;
  const scenarios: GherkinScenario[] = [];
  let currentScenario: { line: number; name: string; tags: string[]; steps: GherkinStep[] } | null = null;
  const examples = new Map<object, string[][]>();
  const unparsed: { line: number; text: string }[] = [];
  let tableTarget: string[][] | null = null;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('#')) {
      const langMatch = trimmed.match(LANG_RE);
      if (langMatch) language = langMatch[1].toLowerCase();
      continue;
    }

    if (trimmed.startsWith('|') && (currentScenario || inBackground)) {
      if (tableTarget) tableTarget.push(parseTableRow(trimmed));
      else unparsed.push({ line: lineNum, text: trimmed });
      continue;
    }
    tableTarget = null;

    if (currentScenario && EXAMPLES_RE.test(trimmed)) {
      tableTarget = examples.get(currentScenario) ?? [];
      examples.set(currentScenario, tableTarget);
      continue;
    }

    if (trimmed.startsWith('@')) {
      const tags = trimmed.split(/\s+/).filter((t) => t.startsWith('@'));
      pendingTags.push(...tags);
      continue;
    }

    const featureMatch = trimmed.match(FEATURE_RE);
    if (featureMatch) {
      featureName = featureMatch[1].trim();
      featureTags.push(...pendingTags);
      pendingTags = [];
      inBackground = false;
      currentScenario = null;
      continue;
    }

    if (BACKGROUND_RE.test(trimmed)) {
      inBackground = true;
      currentScenario = null;
      background = [];
      pendingTags = [];
      continue;
    }

    const scenarioMatch = trimmed.match(SCENARIO_RE);
    if (scenarioMatch) {
      inBackground = false;
      currentScenario = {
        line: lineNum,
        name: scenarioMatch[1].trim(),
        tags: [...pendingTags],
        steps: [],
      };
      pendingTags = [];
      scenarios.push(currentScenario);
      continue;
    }

    const stepMatch = trimmed.match(STEP_RE);
    if (stepMatch) {
      const table: string[][] = [];
      const step = { line: lineNum, keyword: stepMatch[1], text: stepMatch[2].trim(), table };
      tableTarget = table;
      if (inBackground && background) {
        background.push(step);
      } else if (currentScenario) {
        currentScenario.steps.push(step);
      }
    } else if (inBackground || currentScenario) {
      unparsed.push({ line: lineNum, text: trimmed });
    }
  }

  const dropEmptyTable = (step: GherkinStep): GherkinStep => {
    const { table, ...rest } = step;
    return table?.length ? step : rest;
  };
  const expanded = scenarios.flatMap((scenario) => {
    const clean = { ...scenario, steps: scenario.steps.map(dropEmptyTable) };
    const rows = examples.get(scenario);
    return rows && rows.length > 1 ? expandOutline(clean, rows) : [clean];
  });

  return ok({
    language,
    tags: featureTags,
    name: featureName,
    ...(filePath ? { filePath } : {}),
    ...(background ? { background: background.map(dropEmptyTable) } : {}),
    scenarios: expanded,
    lineCount: lines.length,
    ...(unparsed.length ? { unparsed } : {}),
  });
}

export function parseFeatureFile(filePath: string): Result<ParsedFeature> {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    return err('NOT_FOUND', `Feature file not found: ${abs}`);
  }
  try {
    const content = readFileSync(abs, 'utf8');
    return parseGherkinText(content, abs);
  } catch (cause) {
    return err('IO_ERROR', `Failed to read feature file: ${abs}`, { cause });
  }
}

export function findScenarioLine(filePath: string, scenarioName: string): Result<number> {
  const parsed = parseFeatureFile(filePath);
  if (!parsed.ok) return parsed;
  const target = scenarioName.trim();
  const found = parsed.value.scenarios.find((s) => s.name === target);
  if (!found) {
    return err('NOT_FOUND', `Scenario "${scenarioName}" not found in ${filePath}`, {
      details: { available: parsed.value.scenarios.map((s) => ({ name: s.name, line: s.line })) },
    });
  }
  return ok(found.line);
}

export function generateFeature(spec: {
  readonly language?: 'ru' | 'en';
  readonly name: string;
  readonly tags?: readonly string[];
  readonly background?: readonly string[];
  readonly scenarios: readonly { readonly name: string; readonly tags?: readonly string[]; readonly steps: readonly string[] }[];
}): string {
  const lang = spec.language ?? 'ru';
  const out: string[] = [`# language: ${lang}`];
  if (spec.tags?.length) out.push(spec.tags.join(' '));
  out.push(`${lang === 'en' ? 'Feature' : 'Функционал'}: ${spec.name}`, '');

  if (spec.background?.length) {
    out.push(`\t${lang === 'en' ? 'Background' : 'Контекст'}:`);
    for (const step of spec.background) {
      out.push(`\t\t${step}`);
    }
    out.push('');
  }

  for (const scenario of spec.scenarios) {
    if (scenario.tags?.length) out.push(`\t${scenario.tags.join(' ')}`);
    out.push(`\t${lang === 'en' ? 'Scenario' : 'Сценарий'}: ${scenario.name}`);
    for (const step of scenario.steps) {
      out.push(`\t\t${step}`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd() + '\n';
}
