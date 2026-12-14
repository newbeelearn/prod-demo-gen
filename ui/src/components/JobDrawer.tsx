import { useEffect, useRef } from 'preact/hooks';
import { duration, jobTitle } from '../lib/format';
import { cancelJob, toggleLog, useApp, viewJob } from '../store';

// The jobs of this session (left) and the output of the one shown (right); opened from the job pill in the top bar.
export function JobDrawer() {
  const open = useApp((s) => s.logOpen);
  const current = useApp((s) => s.current);
  const jobs = useApp((s) => s.jobs);
  const viewed = useApp((s) => s.viewedJob);
  const lines = useApp((s) => s.jobLines);
  const pre = useRef<HTMLPreElement>(null);
  const job = jobs.find((j) => j.id === viewed) ?? (current !== null && current.id === viewed ? current : null);

  // Opened with no job chosen: show the latest one.
  useEffect(() => {
    if (open && viewed === null && jobs.length > 0) viewJob(jobs[0].id);
  }, [open, viewed, jobs.length]);
  useEffect(() => {
    const el = pre.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [lines.length, open]);

  if (!open) return null;
  return (
    <section class="drawer" aria-label="Jobs">
      <div class="drawer-head">
        <strong style={{ flex: 1 }}>Jobs</strong>
        {current !== null && (
          <button type="button" class="btn small" onClick={() => void cancelJob(current.id)}>
            Cancel {current.command}
          </button>
        )}
        <button type="button" class="btn small" onClick={() => toggleLog(false)}>
          Close
        </button>
      </div>
      <div class="drawer-body">
        <ul class="drawer-jobs" aria-label="Jobs of this session">
          {jobs.length === 0 && <li class="muted">No jobs yet.</li>}
          {jobs.map((j) => (
            <li key={j.id}>
              <button type="button" aria-current={j.id === viewed} onClick={() => viewJob(j.id)}>
                {jobTitle(j)} · <span class={`state-${j.state}`}>{j.state}</span> · {duration(j.startedAt, j.endedAt)}
              </button>
            </li>
          ))}
        </ul>
        <div class="drawer-out">
          {job !== null && job.state !== 'running' && (
            <p class={`state-${job.state}`}>
              {job.state === 'done' ? 'finished' : job.state}
              {job.error !== null ? `: ${job.error}` : ''}
            </p>
          )}
          <pre ref={pre} class="job-output" aria-label="Output">
            {lines.join('\n')}
          </pre>
          {job !== null && job.result !== null && job.result !== undefined && (
            <details>
              <summary>Result (JSON)</summary>
              <pre>{JSON.stringify(job.result, null, 2)}</pre>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
