import { useEffect, useRef, useState } from 'preact/hooks';
import { duration, jobTitle } from '../lib/format';
import { cancelJob, toggleLog, useApp, viewJob } from '../store';

export function JobLog() {
  const open = useApp((s) => s.logOpen);
  const current = useApp((s) => s.current);
  const jobs = useApp((s) => s.jobs);
  const viewed = useApp((s) => s.viewedJob);
  const lines = useApp((s) => s.jobLines);
  const [, tick] = useState(0);
  const pre = useRef<HTMLPreElement>(null);
  const job = jobs.find((j) => j.id === viewed) ?? (current !== null && current.id === viewed ? current : null);

  useEffect(() => {
    if (current === null) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [current?.id]);
  useEffect(() => {
    const el = pre.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [lines.length, open]);

  return (
    <footer class={open ? 'joblog open' : 'joblog'}>
      <div class="joblog-head">
        <button type="button" class="link" onClick={() => toggleLog()}>
          {open ? '▾ Output' : '▸ Output'}
        </button>
        {current !== null ? (
          <span class="running">
            running: {jobTitle(current)} ({duration(current.startedAt, null)})
            <button type="button" class="danger small" onClick={() => void cancelJob(current.id)}>
              Cancel
            </button>
          </span>
        ) : (
          <span class="muted">no job running</span>
        )}
        <span class="spacer" />
        {jobs.length > 0 && (
          <select aria-label="Job" value={viewed ?? ''} onChange={(e) => viewJob(e.currentTarget.value)}>
            {viewed === null && <option value="">earlier jobs</option>}
            {jobs.map((j) => (
              <option value={j.id}>
                {jobTitle(j)}: {j.state} ({duration(j.startedAt, j.endedAt)})
              </option>
            ))}
          </select>
        )}
      </div>
      {open && (
        <div class="joblog-body">
          {job !== null && job.state !== 'running' && (
            <p class={job.state === 'done' ? 'muted' : 'error-text'}>
              {job.state === 'done' ? 'finished' : job.state}
              {job.error !== null ? `: ${job.error}` : ''}
            </p>
          )}
          <pre ref={pre}>{lines.join('\n')}</pre>
          {job !== null && job.result !== null && job.result !== undefined && (
            <details>
              <summary>Result (JSON)</summary>
              <pre>{JSON.stringify(job.result, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
    </footer>
  );
}
