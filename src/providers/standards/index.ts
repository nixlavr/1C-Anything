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
  readonly standards: readonly string[];
  readonly edt_codes: readonly string[];
  readonly external_sources: readonly string[];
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

export interface StandardsSearchHit {
  readonly kind: 'acc-diagnostic' | 'source-diagnostic';
  readonly code: string;
  readonly family: string;
  readonly title: string;
  readonly severity?: string;
  readonly recommendation?: string;
  readonly standards?: readonly string[];
  readonly edtCodes?: readonly string[];
  readonly sourceUrl?: string;
  readonly score: number;
}

interface StandardsCache {
  readonly accVersion: string;
  readonly accProduct: string;
  readonly accDiagnostics: readonly AccDiagnostic[];
  readonly sourceFamilies: readonly DiagnosticSourceFamily[];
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

    cachedIndex = {
      accProduct: accJson.source?.product ?? 'ACC',
      accVersion: accJson.source?.product_version ?? 'unknown',
      accDiagnostics: Array.isArray(accJson.diagnostics) ? accJson.diagnostics : [],
      sourceFamilies: Array.isArray(sourcesJson.families) ? sourcesJson.families : [],
    };
    return ok(cachedIndex);
  } catch (cause) {
    return err('IO_ERROR', 'Failed to load v8std standards data.', { cause });
  }
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-zа-яё0-9_]+/i)
    .filter((token) => token.length >= 2);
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

  if (!options.family || options.family === 'acc') {
    for (const d of indexRes.value.accDiagnostics) {
      if (options.severity && d.severity.toLowerCase() !== options.severity.toLowerCase()) {
        continue;
      }
      const haystack = `${d.code} ${d.description} ${d.recommendation} ${d.edt_codes.join(' ')} ${d.standards.join(' ')}`;
      const score = scoreText(queryLower, queryTokens, haystack, d.code);
      if (score > 0) {
        hits.push({
          kind: 'acc-diagnostic',
          code: d.code,
          family: 'acc',
          title: d.description,
          severity: d.severity,
          recommendation: d.recommendation || undefined,
          standards: d.standards,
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
      standards: acc.standards,
      edtCodes: acc.edt_codes,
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
    families: indexRes.value.sourceFamilies.map((f) => ({
      family: f.family,
      repository: f.repository,
      license: f.license,
      count: f.diagnostics.length,
    })),
    onlineMcpUrl: 'https://ai.v8std.ru/mcp',
  });
}
