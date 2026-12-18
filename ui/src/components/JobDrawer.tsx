import { useEffect, useRef } from 'preact/hooks';
import { api, type JobInfo } from '../api';
import { failureOf, type FailureReport } from '../lib/failure';
import { duration, jobTitle } from '../lib/format';
import { cancelJob, selectDemo, selectScene, store, toggleLog, useApp, viewJob } from '../store';

// Opens the scene where the test failed, so that its steps can be redone from the scene card.
async function showScene(demo: string, scene: string): Promise<void> {
  if (store.getState().selected !== demo) await selectDemo(demo);
  selectScene(scene);
  toggleLog(false);
}

// What the page looked like when the test failed: the scene, the statement, the reason and a screenshot.
function FailureCard({ job, failure }: { job: JobInfo; failure: FailureReport }) {
  const demo = job.demo;
  const file = (f: string) => (demo === null ? '' : `${api.fileUrl(demo, f)}?v=${encodeURIComponent(job.endedAt ?? '')}`);
  return (
    <div class="failure" role="group" aria-label="Why it failed">
      <p>
        <strong>{failure.scene === null ? 'Before the first scene' : `Scene ${failure.scene}`}</strong>
        {failure.line !== null && ` · line ${failure.line}`}
      </p>
      {failure.statement !== null && <code class="failure-statement">{failure.statement}</code>}
      <p>{failure.reason}</p>
      {failure.blockedBy.map((b) => (
        <p key={b}>
          Covered by <code>{b}</code>
        </p>
      ))}
      <div class="failure-actions">
        {demo !== null && failure.scene !== null && (
          <button type="button" class="btn small" onClick={() => void showScene(demo, failure.scene as string)}>
            Show scene
          </button>
        )}
        {demo !== null && failure.snapshot !== null && (
          <a class="btn small" href={file(failure.snapshot)} target="_blank" rel="noreferrer">
            Page text
          </a>
        )}
      </div>
      {demo !== null && failure.screenshot !== null && (
        <a href={file(failure.screenshot)} target="_blank" rel="noreferrer">
          <img class="failure-shot" src={file(failure.screenshot)} alt="The page when the test failed" />
        </a>
      )}
    </div>
  );
}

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
              {job.error !== null ? `: ${failureOf(job) === null ? job.error : job.error.split('\n')[0]}` : ''}
            </p>
          )}
          {job !== null && failureOf(job) !== null && <FailureCard job={job} failure={failureOf(job) as FailureReport} />}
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
