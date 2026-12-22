import { existsSync, readFileSync } from 'node:fs';

export interface StepReport {
  readonly index: number;
  readonly action: string;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly text?: string;
  readonly line?: number;
  readonly error?: string;
  readonly data?: unknown;
  readonly openForms?: readonly string[];
  readonly messages?: readonly string[];
  /** Text of the modal question/error window that covered the form when the step failed. */
  readonly dialog?: string;
  readonly durationMs?: number;
}

export interface ScenarioReport {
  readonly name: string;
  /** Absent when the manager was interrupted in the middle of the scenario. */
  readonly status?: 'passed' | 'failed';
  readonly durationMs?: number;
  readonly steps: readonly StepReport[];
}

export interface TestRunReport {
  readonly ok: boolean;
  readonly connected: boolean;
  readonly completed: boolean;
  readonly error?: string;
  readonly durationMs?: number;
  readonly scenarios: readonly ScenarioReport[];
}

export function summarizeReport(report: TestRunReport) {
  const steps = report.scenarios.flatMap((s) => s.steps);
  const count = (status: StepReport['status']) => steps.filter((s) => s.status === status).length;
  const passed = report.scenarios.filter((s) => s.status === 'passed').length;
  return {
    scenarios: report.scenarios.length,
    scenariosPassed: passed,
    scenariosFailed: report.scenarios.length - passed,
    steps: steps.length,
    stepsPassed: count('passed'),
    stepsFailed: count('failed'),
    stepsSkipped: count('skipped'),
    failures: report.scenarios.flatMap((scenario) =>
      scenario.steps
        .filter((s) => s.status === 'failed')
        .map((s) => ({
          scenario: scenario.name,
          action: s.action,
          text: s.text,
          line: s.line,
          error: s.error,
          openForms: s.openForms,
          messages: s.messages,
          dialog: s.dialog,
        })),
    ),
  };
}

/** Reads a JSON file another process may be writing; undefined means "not there or not complete yet". */
export function readJsonFile<T>(path: string): T | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as T;
  } catch {
    return undefined;
  }
}
