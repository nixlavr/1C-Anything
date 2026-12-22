export type ObservationSource =
  | 'platform-cli'
  | 'xml-parser'
  | 'xml-builder'
  | 'web-playwright'
  | 'vanessa-mcp'
  | 'vanessa-cli'
  | 'gherkin-parser'
  | 'testclient'
  | 'standards-index'
  | 'bsl-ls'
  | 'config-loader'
  | 'filesystem';

export interface EvidenceRecord {
  readonly source: ObservationSource;
  readonly tool: string;
  readonly timestamp: string;
  readonly durationMs: number;
  readonly inputs?: Record<string, unknown>;
  readonly artifacts?: readonly string[];
  readonly warnings?: readonly string[];
  readonly limitations?: readonly string[];
}

export interface ToolEnvelope<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly error?: {
    readonly code: string;
    readonly message: string;
    readonly remediation?: string;
    readonly details?: Record<string, unknown>;
    readonly cause?: string;
  };
  readonly evidence: EvidenceRecord;
}

export function makeEnvelope<T>(
  tool: string,
  source: ObservationSource,
  startedAt: number,
  result: { ok: true; value: T } | { ok: false; error: { code: string; message: string; remediation?: string; details?: Record<string, unknown>; cause?: string } },
  meta?: {
    inputs?: Record<string, unknown>;
    artifacts?: readonly string[];
    warnings?: readonly string[];
    limitations?: readonly string[];
  },
): ToolEnvelope<T> {
  const evidence: EvidenceRecord = {
    source,
    tool,
    timestamp: new Date().toISOString(),
    durationMs: Math.max(0, Date.now() - startedAt),
    ...(meta?.inputs ? { inputs: meta.inputs } : {}),
    ...(meta?.artifacts?.length ? { artifacts: meta.artifacts } : {}),
    ...(meta?.warnings?.length ? { warnings: meta.warnings } : {}),
    ...(meta?.limitations?.length ? { limitations: meta.limitations } : {}),
  };

  if (result.ok) {
    return { ok: true, data: result.value, evidence };
  }
  return { ok: false, error: result.error, evidence };
}
