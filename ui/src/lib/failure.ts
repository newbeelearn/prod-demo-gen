// The failure report of a test that failed while pdg collected, observed or recorded it (docs/runbook.md).
export interface FailureReport {
  mode: string;
  scene: string | null;
  line: number | null;
  statement: string | null;
  reason: string;
  locator: string | null;
  blockedBy: string[];
  url: string | null;
  screenshot: string | null;
  snapshot: string | null;
}

// The report travels in the result of the failed job as { diagnostics }.
export function failureOf(job: { state: string; result: unknown }): FailureReport | null {
  if (job.state !== 'failed' || typeof job.result !== 'object' || job.result === null) return null;
  const d = (job.result as { diagnostics?: unknown }).diagnostics;
  return typeof d === 'object' && d !== null && typeof (d as FailureReport).reason === 'string' ? (d as FailureReport) : null;
}
