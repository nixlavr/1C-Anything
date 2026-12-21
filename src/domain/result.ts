export type Result<T, E = ToolError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'CONFIG_ERROR'
  | 'NOT_FOUND'
  | 'PLATFORM_MISSING'
  | 'EXECUTION_FAILED'
  | 'TIMEOUT'
  | 'XML_ERROR'
  | 'WEB_ERROR'
  | 'VANESSA_ERROR'
  | 'UNSUPPORTED'
  | 'IO_ERROR';

export interface ToolError {
  readonly code: ErrorCode;
  readonly message: string;
  readonly remediation?: string;
  readonly details?: Record<string, unknown>;
  readonly cause?: string;
}

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err(
  code: ErrorCode,
  message: string,
  options?: {
    remediation?: string;
    details?: Record<string, unknown>;
    cause?: unknown;
  },
): Result<never, ToolError> {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(options?.remediation ? { remediation: options.remediation } : {}),
      ...(options?.details ? { details: options.details } : {}),
      ...(options?.cause !== undefined
        ? { cause: options.cause instanceof Error ? options.cause.message : String(options.cause) }
        : {}),
    },
  };
}

export function isOk<T, E>(result: Result<T, E>): result is { readonly ok: true; readonly value: T } {
  return result.ok;
}
