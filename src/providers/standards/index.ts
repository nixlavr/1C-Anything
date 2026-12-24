import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Result, err, ok } from '../../domain/index.js';

export interface AccDiagnostic {
  readonly code: string;
  readonly description: string;
  readonly severity: string;
  readonly recommendation: string;
  readonly estimated_fix_minutes: number;
  readonly standards: readonly StandardRef[];
  readonly edt_codes: readonly string[];
  readonly external_sources: readonly string[];
}

export interface StandardRef {
  readonly standard: string;
  readonly clause: string;
  readonly source_url: string;
}

export interface DiagnosticSourceEntry {
  readonly id: string;
  readonly source_path: string;
  readonly source_url: string;
  readonly content_sha256: string;
}

export interface DiagnosticSourceFamily {
  readonly family: string;
  readonly repository: string;
  readonly revision: string;
  readonly license: string;
  readonly source_root: string;
  readonly diagnostics: readonly DiagnosticSourceEntry[];
}

export interface StandardClause {
  readonly n: string;
  readonly text: string;
  readonly diagnostics?: readonly string[];
  readonly fixes?: readonly string[];
}

export interface Standard {
  readonly id: string;
  readonly title: string;
  readonly intro: string;
  readonly clauses: readonly StandardClause[];
  readonly deprecated: boolean;
  readonly section: readonly string[];
  readonly url: string;
  readonly its: string;
}

export interface StandardsSearchHit {
  readonly kind: 'standard' | 'acc-diagnostic' | 'source-diagnostic';
  readonly code: string;
  readonly family: string;
  readonly title: string;
  readonly severity?: string;
  readonly recommendation?: string;
  readonly standards?: readonly string[];
  readonly edtCodes?: readonly string[];
  readonly sourceUrl?: string;
  readonly section?: readonly string[];
  readonly snippet?: string;
  readonly deprecated?: boolean;
  readonly diagnostics?: readonly string[];
  readonly relatedClauses?: readonly { readonly code: string; readonly title: string; readonly text: string }[];
  readonly score: number;
}

interface StandardsCache {
  readonly accVersion: string;
  readonly accProduct: string;
  readonly accDiagnostics: readonly AccDiagnostic[];
  readonly sourceFamilies: readonly DiagnosticSourceFamily[];
  readonly standards: readonly Standard[];
  readonly standardsSource: { readonly repository: string; readonly revision: string; readonly license: string };
}

let cachedIndex: StandardsCache | null = null;

function resolveDataDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '..', '..', '..', 'data', 'standards'),
    resolve(here, '..', '..', 'data', 'standards'),
    resolve(process.cwd(), 'data', 'standards'),
  ];
  for (const candidate of candidates) {
    if (existsSync(resolve(candidate, 'acc-diagnostics.json'))) {
      return candidate;
    }
  }
  return candidates[0];
}

function loadIndex(): Result<StandardsCache> {
  if (cachedIndex) return ok(cachedIndex);
  const dataDir = resolveDataDir();
  const accPath = resolve(dataDir, 'acc-diagnostics.json');
  const sourcesPath = resolve(dataDir, 'diagnostic-sources.json');
  const stdPath = resolve(dataDir, 'std.json');

  if (!existsSync(accPath)) {
    return err('NOT_FOUND', `Standards index not found at ${accPath}`, {
      remediation: 'Ensure data/standards/acc-diagnostics.json is present in the 1c-anything installation.',
    });
  }

  try {
    const accJson = JSON.parse(readFileSync(accPath, 'utf8')) as {
      source?: { product?: string; product_version?: string };
      diagnostics?: AccDiagnostic[];
    };
    const sourcesJson = existsSync(sourcesPath)
      ? (JSON.parse(readFileSync(sourcesPath, 'utf8')) as { families?: DiagnosticSourceFamily[] })
      : { families: [] };
    const stdJson = existsSync(stdPath)
      ? (JSON.parse(readFileSync(stdPath, 'utf8')) as {
          source?: { repository?: string; revision?: string; license?: string };
          standards?: Standard[];
        })
      : {};

    cachedIndex = {
      accProduct: accJson.source?.product ?? 'ACC',
      accVersion: accJson.source?.product_version ?? 'unknown',
      accDiagnostics: Array.isArray(accJson.diagnostics) ? accJson.diagnostics : [],
      sourceFamilies: Array.isArray(sourcesJson.families) ? sourcesJson.families : [],
      standards: Array.isArray(stdJson.standards) ? stdJson.standards : [],
      standardsSource: {
        repository: stdJson.source?.repository ?? 'https://github.com/zeegin/v8std',
        revision: stdJson.source?.revision ?? 'unknown',
        license: stdJson.source?.license ?? 'CC0-1.0',
      },
    };
    return ok(cachedIndex);
  } catch (cause) {
    return err('IO_ERROR', 'Failed to load v8std standards data.', { cause });
  }
}

/** Russian words change their endings: long words are matched by their stem. */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-я0-9_]+/i)
    .filter((token) => token.length >= 2)
    .map((token) => (token.length > 5 && /[а-я]/.test(token) ? token.slice(0, Math.max(5, token.length - 2)) : token));
}

/** Accepts 783, std783, #std783, std783:1.1, std783 1.1 and 783/1.1. */
function parseStandardRef(ref: string): { readonly id: string; readonly clause?: string } | null {
  const m = ref.trim().match(/^#?(?:std)?\s*(\d+)(?:\s*[:/ ]\s*(?:п\.?\s*)?([\dА-ЯA-Z.]+?))?\.?$/i);
  return m ? { id: m[1], clause: m[2] } : null;
}

function snippet(text: string, tokens: readonly string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase().replace(/ё/g, 'е');
  const at = tokens.map((t) => lower.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, at - 80);
  return `${start > 0 ? '…' : ''}${flat.slice(start, start + 280)}${start + 280 < flat.length ? '…' : ''}`;
}

function searchStandardTexts(
  standards: readonly Standard[],
  queryLower: string,
  tokens: readonly string[],
): StandardsSearchHit[] {
  const ref = parseStandardRef(queryLower);
  const hits: StandardsSearchHit[] = [];
  for (const std of standards) {
    const titleLower = std.title.toLowerCase().replace(/ё/g, 'е');
    const sectionLower = std.section.join(' ').toLowerCase();
    const titleScore =
      (titleLower.includes(queryLower) ? 40 : 0) + tokens.filter((t) => titleLower.includes(t)).length * 12 +
      tokens.filter((t) => sectionLower.includes(t)).length * 3;
    const parts = [{ n: '', text: std.intro } as StandardClause, ...std.clauses];
    for (const clause of parts) {
      if (!clause.text) continue;
      const lower = clause.text.toLowerCase().replace(/ё/g, 'е');
      const matched = tokens.filter((t) => lower.includes(t)).length;
      let score = titleScore + matched * 6 + (lower.includes(queryLower) ? 25 : 0);
      if (ref && ref.id === std.id) score += ref.clause ? (ref.clause === clause.n ? 200 : 50) : 150;
      if (tokens.length > 1 && matched === 0 && !(ref && ref.id === std.id)) continue;
      if (score <= 0) continue;
      if (std.deprecated) score = Math.floor(score / 2);
      hits.push({
        kind: 'standard',
        code: clause.n ? `std${std.id}:${clause.n}` : `std${std.id}`,
        family: 'std',
        title: std.title,
        section: std.section,
        snippet: snippet(clause.text, tokens),
        diagnostics: clause.diagnostics,
        deprecated: std.deprecated || undefined,
        sourceUrl: std.url,
        score,
      });
    }
  }
  // One standard should not crowd out the others: keep its best clauses only.
  const perStandard = new Map<string, number>();
  return hits
    .sort((a, b) => b.score - a.score)
    .filter((hit) => {
      const id = hit.code.split(':')[0];
      const seen = perStandard.get(id) ?? 0;
      perStandard.set(id, seen + 1);
      return seen < 3;
    });
}

function scoreText(queryLower: string, queryTokens: readonly string[], targetText: string, exactCode?: string): number {
  let score = 0;
  if (exactCode && exactCode.toLowerCase() === queryLower) {
    score += 100;
  } else if (exactCode && exactCode.toLowerCase().includes(queryLower)) {
    score += 40;
  }

  const targetLower = targetText.toLowerCase();
  if (targetLower.includes(queryLower)) {
    score += 25;
  }

  for (const token of queryTokens) {
    if (targetLower.includes(token)) {
      score += 5;
    }
  }
  return score;
}

export function searchStandards(
  query: string,
  options: { readonly limit?: number; readonly severity?: string; readonly family?: string } = {},
): Result<{ readonly query: string; readonly total: number; readonly hits: readonly StandardsSearchHit[] }> {
  const indexRes = loadIndex();
  if (!indexRes.ok) return indexRes;

  const trimmed = query.trim();
  if (!trimmed) {
    return err('INVALID_INPUT', 'Search query must not be empty.');
  }

  const limit = Math.max(1, Math.min(options.limit ?? 15, 50));
  const queryLower = trimmed.toLowerCase();
  const queryTokens = tokenize(trimmed);
  const hits: StandardsSearchHit[] = [];

  if (!options.family || options.family === 'std') {
    if (!options.severity) hits.push(...searchStandardTexts(indexRes.value.standards, queryLower, queryTokens));
  }

  if (!options.family || options.family === 'acc') {
    for (const d of indexRes.value.accDiagnostics) {
      if (options.severity && d.severity.toLowerCase() !== options.severity.toLowerCase()) {
        continue;
      }
      const haystack = `${d.code} ${d.description} ${d.recommendation} ${d.edt_codes.join(' ')} ${standardCodes(d).join(' ')}`;
      const score = scoreText(queryLower, queryTokens, haystack, d.code);
      if (score > 0) {
        hits.push({
          kind: 'acc-diagnostic',
          code: d.code,
          family: 'acc',
          title: d.description,
          severity: d.severity,
          recommendation: d.recommendation || undefined,
          standards: standardCodes(d),
          edtCodes: d.edt_codes,
          score,
        });
      }
    }
  }

  for (const family of indexRes.value.sourceFamilies) {
    if (options.family && options.family !== family.family) continue;
    for (const entry of family.diagnostics) {
      const score = scoreText(queryLower, queryTokens, `${entry.id} ${entry.source_path}`, entry.id);
      if (score > 0) {
        hits.push({
          kind: 'source-diagnostic',
          code: entry.id,
          family: family.family,
          title: entry.id,
          sourceUrl: entry.source_url,
          score,
        });
      }
    }
  }

  hits.sort((a, b) => b.score - a.score || a.code.localeCompare(b.code));
  return ok({
    query: trimmed,
    total: hits.length,
    hits: hits.slice(0, limit),
  });
}

/** Standard clauses checked by a diagnostic, e.g. "bslls:UsingCancelParameter" → ["std686:1"]. */
export function standardsForDiagnostic(code: string): string[] {
  const indexRes = loadIndex();
  if (!indexRes.ok) return [];
  let byDiagnostic = diagnosticClauses.get(indexRes.value);
  if (!byDiagnostic) {
    byDiagnostic = new Map();
    for (const std of indexRes.value.standards) {
      for (const clause of std.clauses) {
        for (const d of clause.diagnostics ?? []) {
          const key = d.toLowerCase();
          byDiagnostic.set(key, [...(byDiagnostic.get(key) ?? []), `std${std.id}:${clause.n}`]);
        }
      }
    }
    diagnosticClauses.set(indexRes.value, byDiagnostic);
  }
  return byDiagnostic.get(code.toLowerCase()) ?? [];
}

const diagnosticClauses = new WeakMap<StandardsCache, Map<string, string[]>>();

function standardCodes(d: AccDiagnostic): string[] {
  return d.standards.map((ref) => `${ref.standard}:${ref.clause}`);
}

function findClause(standards: readonly Standard[], id: string, clause: string) {
  const std = standards.find((s) => s.id === id);
  const found = std?.clauses.find((c) => c.n === clause);
  return std && found ? { code: `std${id}:${clause}`, title: std.title, text: found.text } : undefined;
}

/** The short set of key rules agents follow, shipped as skills/1c-standards/RULES.md. */
export function readStandardsRules(): Result<string> {
  const rulesPath = resolve(resolveDataDir(), '..', '..', 'skills', '1c-standards', 'RULES.md');
  if (!existsSync(rulesPath)) {
    return err('NOT_FOUND', `Standards rules not found at ${rulesPath}`, {
      remediation: 'Reinstall 1c-anything: skills/1c-standards/RULES.md is part of the package.',
    });
  }
  return ok(readFileSync(rulesPath, 'utf8'));
}

/** The default (typical) style guide for managed forms (skills/1c-forms/TYPICAL-STYLE.md), derived from the УНФ forms. */
export function readFormStyleGuide(): Result<string> {
  const guidePath = resolve(resolveDataDir(), '..', '..', 'skills', '1c-forms', 'TYPICAL-STYLE.md');
  if (!existsSync(guidePath)) {
    return err('NOT_FOUND', `Form style guide not found at ${guidePath}`, {
      remediation: 'Reinstall 1c-anything: skills/1c-forms/TYPICAL-STYLE.md is part of the package.',
    });
  }
  return ok(readFileSync(guidePath, 'utf8'));
}

export function getStandard(
  ref: string,
): Result<
  | (Standard & { readonly code: string })
  | (Omit<Standard, 'clauses' | 'intro'> & { readonly code: string; readonly clause: StandardClause })
> {
  const indexRes = loadIndex();
  if (!indexRes.ok) return indexRes;
  const parsed = parseStandardRef(ref);
  if (!parsed) return err('INVALID_INPUT', `"${ref}" is not a standard reference; use 783, std783 or std783:1.1.`);
  const std = indexRes.value.standards.find((s) => s.id === parsed.id);
  if (!std) {
    return err('NOT_FOUND', `Standard std${parsed.id} is not in the local v8std index.`, {
      remediation: 'Find the standard with standards_search or standards_catalog.',
    });
  }
  if (!parsed.clause) return ok({ ...std, code: `std${std.id}` });
  const clause = std.clauses.find((c) => c.n === parsed.clause);
  if (!clause) {
    return err('NOT_FOUND', `std${std.id} has no clause ${parsed.clause}.`, {
      details: { clauses: std.clauses.map((c) => c.n) },
    });
  }
  const { clauses: _clauses, intro: _intro, ...meta } = std;
  return ok({ ...meta, code: `std${std.id}:${clause.n}`, clause });
}

export interface StandardsCatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly section: string;
  readonly clauses: number;
  readonly deprecated?: boolean;
}

/** Table of contents of the standards; section filters by a part of the section path. */
export function listStandards(
  options: { readonly section?: string; readonly includeDeprecated?: boolean } = {},
): Result<{ readonly total: number; readonly standards: readonly StandardsCatalogEntry[] }> {
  const indexRes = loadIndex();
  if (!indexRes.ok) return indexRes;
  const filter = options.section?.trim().toLowerCase();
  const standards = indexRes.value.standards
    .filter((s) => options.includeDeprecated || !s.deprecated)
    .filter((s) => !filter || s.section.join(' / ').toLowerCase().includes(filter) || s.title.toLowerCase().includes(filter))
    .map((s) => ({
      id: `std${s.id}`,
      title: s.title,
      section: s.section.join(' / '),
      clauses: s.clauses.length,
      ...(s.deprecated ? { deprecated: true } : {}),
    }))
    .sort((a, b) => a.section.localeCompare(b.section, 'ru') || a.title.localeCompare(b.title, 'ru'));
  return ok({ total: standards.length, standards });
}

export function getDiagnosticByCode(code: string): Result<StandardsSearchHit> {
  const indexRes = loadIndex();
  if (!indexRes.ok) return indexRes;

  const target = code.trim().toLowerCase();
  const acc = indexRes.value.accDiagnostics.find(
    (d) => d.code.toLowerCase() === target || d.edt_codes.some((e) => e.toLowerCase() === target),
  );
  if (acc) {
    return ok({
      kind: 'acc-diagnostic',
      code: acc.code,
      family: 'acc',
      title: acc.description,
      severity: acc.severity,
      recommendation: acc.recommendation || undefined,
      standards: standardCodes(acc),
      edtCodes: acc.edt_codes,
      relatedClauses: acc.standards.flatMap((ref) => {
        const found = findClause(indexRes.value.standards, ref.standard.replace(/^std/, ''), ref.clause);
        return found ? [found] : [];
      }),
      score: 100,
    });
  }

  for (const family of indexRes.value.sourceFamilies) {
    const entry = family.diagnostics.find((e) => e.id.toLowerCase() === target);
    if (entry) {
      return ok({
        kind: 'source-diagnostic',
        code: entry.id,
        family: family.family,
        title: entry.id,
        sourceUrl: entry.source_url,
        score: 100,
      });
    }
  }

  return err('NOT_FOUND', `Diagnostic "${code}" not found in local v8std index.`, {
    remediation: 'Try standards_search with keywords or check https://ai.v8std.ru/mcp for extended docs.',
  });
}

export function listStandardsSources(): Result<{
  readonly acc: { readonly product: string; readonly version: string; readonly count: number };
  readonly standards: { readonly repository: string; readonly revision: string; readonly license: string; readonly count: number };
  readonly families: readonly {
    readonly family: string;
    readonly repository: string;
    readonly license: string;
    readonly count: number;
  }[];
  readonly onlineMcpUrl: string;
}> {
  const indexRes = loadIndex();
  if (!indexRes.ok) return indexRes;

  return ok({
    acc: {
      product: indexRes.value.accProduct,
      version: indexRes.value.accVersion,
      count: indexRes.value.accDiagnostics.length,
    },
    standards: { ...indexRes.value.standardsSource, count: indexRes.value.standards.length },
    families: indexRes.value.sourceFamilies.map((f) => ({
      family: f.family,
      repository: f.repository,
      license: f.license,
      count: f.diagnostics.length,
    })),
    onlineMcpUrl: 'https://ai.v8std.ru/mcp',
  });
}
