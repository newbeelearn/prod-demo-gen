# prd-demo-gen — UI-2 (local server: `pdg ui`)

**Scope:** the local server of the web interface, no frontend yet. `pdg ui` starts an HTTP server on `127.0.0.1` with a JSON API for every authoring operation: demos and their specs, scene edits, settings, preview data and build files, jobs with live output and cancel, and change notifications when files change on disk. UI-3 (the Preact frontend) talks only to this API, and later the phase 2 chat agent will use the same API as its tools. Needs UI-1.

**Design:**

1. **Jobs run the CLI.** A job is `node bin/pdg.js <command> ...` in a child process with `PDG_RESULT` set (UI-1). Its output lines are kept (last 5000) and streamed as server-sent events; the result file gives the structured result. One job at a time; cancel stops the whole process group (SIGTERM, SIGKILL after 5 s), so Playwright and ffmpeg stop too. The server never runs a stage in its own process, because the stages block the event loop.
2. **Only known commands.** A job request is `{ command, options }`; each command has a strict zod schema and is turned into an argv by code (`src/ui/commands.ts`). There is no way to pass raw arguments. Values are passed as `--flag=value`, so a narration that starts with `-` stays a value. Commands: `new`, `run`, `lint`, `preview`, `propose`, `narrate`, `stitch`, `codegen`, `author`.
3. **Files stay the truth.** Spec, `pdg.config.json` and `demo.config.json` are read from disk on every request; nothing is cached. Raw spec saves need the `fileHash` the editor started from (409 otherwise); scene edits go through `pdg scene`; config saves are validated with the zod schema and written with `$schema` first. While a job runs for a demo, spec and scene writes for that demo are refused (409).
4. **Local only.** The server listens on `127.0.0.1` only, answers only requests whose `Host` is `127.0.0.1`, `localhost` or `[::1]` (protection against DNS rebinding), refuses a foreign `Origin` or `Sec-Fetch-Site: cross-site`, and takes bodies only as `application/json` (a web page cannot send that to another site without a preflight, which the server does not answer).
5. **No new dependencies.** `node:http`, `node:child_process`, `fs.watch` (recursive, Node 20 or newer) and zod, which is already used.

**Not in this step:** the frontend (UI-3; until then `/` shows a placeholder page, and `ui/dist/` is served when it exists), authentication (local use only), several jobs at once.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order, after UI-1 is done. The test counts assume the end-to-end tests run, as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with UI-1 applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: job commands

**Context:** Turns a job request from the interface into the argv of a CLI command. Each command has a strict schema (unknown options are refused) and only these commands can be run. `sceneArgv` does the same for `pdg scene`.
**Target Files:** `src/ui/commands.ts` (new), `tests/ui-commands.test.ts` (new)

**Change 1:** `src/ui/commands.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { z } from 'zod';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { LEVELS } from '../ai/brief';
import { STAGE_NAMES } from '../pipeline/orchestrator';

const Name = z.string().regex(SCENE_ID_PATTERN, 'must be kebab-case');
const Text = z.string().trim().min(1);
const Url = z.string().regex(/^(https?|file):\/\/\S+$/, 'must start with http://, https:// or file://');
const Stage = z.enum(STAGE_NAMES);
const Count = z.number().int().min(1);

const Placement = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('append') }).strict(),
  z.object({ kind: z.literal('after'), scene: Name }).strict(),
  z.object({ kind: z.literal('replace'), scene: Name }).strict(),
]);

const Jobs = {
  new: z.object({ demo: Name, url: Url }).strict(),
  run: z
    .object({
      demo: Name,
      from: Stage.optional(),
      to: Stage.optional(),
      force: z.boolean().optional(),
      mock: z.boolean().optional(),
      draft: z.boolean().optional(),
      headed: z.boolean().optional(),
      narrate: z.boolean().optional(),
    })
    .strict(),
  lint: z.object({ demo: Name }).strict(),
  preview: z.object({ demo: Name }).strict(),
  propose: z.object({ demo: Name, apply: z.boolean().optional(), dryRun: z.boolean().optional() }).strict(),
  narrate: z
    .object({
      demo: Name,
      level: z.enum(LEVELS).optional(),
      dryRun: z.boolean().optional(),
      samples: Count.optional(),
      regenerate: z.array(Name).optional(),
      rewrite: z.boolean().optional(),
    })
    .strict(),
  stitch: z.object({ demo: Name, placement: Placement.optional(), dryRun: z.boolean().optional() }).strict(),
  codegen: z
    .object({
      demo: Name,
      url: Url.optional(),
      placement: Placement.optional(),
      noStitch: z.boolean().optional(),
      dryRun: z.boolean().optional(),
      loadStorage: Text.optional(),
      saveStorage: Text.optional(),
    })
    .strict(),
  author: z
    .object({
      demo: Name,
      url: Url.optional(),
      goals: z.array(Text).min(1),
      steps: Count.optional(),
      vision: z.enum(['off', 'screenshot']).optional(),
      headed: z.boolean().optional(),
      loadStorage: Text.optional(),
      placement: Placement.optional(),
      dryRun: z.boolean().optional(),
      narrate: z.boolean().optional(),
    })
    .strict(),
} as const;

export type JobCommand = keyof typeof Jobs;
export const JOB_COMMANDS = Object.keys(Jobs) as JobCommand[];

export interface JobRequest {
  command: JobCommand;
  demo: string;
  argv: string[];
}

function issuesOf(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.map(String).join('.') || '(options)'}: ${i.message}`).join('; ');
}

function placementFlags(p: z.infer<typeof Placement> | undefined): string[] {
  if (p === undefined) return [];
  if (p.kind === 'append') return ['--append'];
  return value(p.scene, `--${p.kind}`);
}

function flag(on: boolean | undefined, name: string): string[] {
  return on === true ? [name] : [];
}

// --name=value keeps a value that starts with "-" from being read as an option
function value(v: string | number | undefined, name: string): string[] {
  return v === undefined ? [] : [`${name}=${String(v)}`];
}

export function jobRequest(command: string, options: unknown): JobRequest {
  if (!(JOB_COMMANDS as string[]).includes(command)) {
    throw new Error(`unknown command "${command}" (use ${JOB_COMMANDS.join(', ')})`);
  }
  const parsed = Jobs[command as JobCommand].safeParse(options ?? {});
  if (!parsed.success) throw new Error(`${command}: ${issuesOf(parsed.error)}`);
  const o = parsed.data as Record<string, any>;
  const demo = o.demo as string;
  let argv: string[];
  switch (command as JobCommand) {
    case 'new':
      argv = ['new', demo, ...value(o.url, '--url')];
      break;
    case 'run':
      argv = ['run', demo, ...value(o.from, '--from'), ...value(o.to, '--to'), ...flag(o.force, '--force'), ...flag(o.mock, '--mock'), ...flag(o.draft, '--draft'), ...flag(o.headed, '--headed'), ...flag(o.narrate, '--narrate')];
      break;
    case 'lint':
    case 'preview':
      argv = [command, demo];
      break;
    case 'propose':
      argv = ['propose', demo, ...flag(o.apply, '--apply'), ...flag(o.dryRun, '--dry-run')];
      break;
    case 'narrate':
      argv = ['narrate', demo, ...value(o.level, '--level'), ...flag(o.dryRun, '--dry-run'), ...value(o.samples, '--samples'), ...(o.regenerate !== undefined && o.regenerate.length > 0 ? value(o.regenerate.join(','), '--regenerate') : []), ...flag(o.rewrite, '--rewrite')];
      break;
    case 'stitch':
      argv = ['stitch', demo, ...placementFlags(o.placement), ...flag(o.dryRun, '--dry-run')];
      break;
    case 'codegen':
      argv = ['codegen', demo, ...value(o.url, '--url'), ...placementFlags(o.placement), ...flag(o.noStitch, '--no-stitch'), ...flag(o.dryRun, '--dry-run'), ...value(o.loadStorage, '--load-storage'), ...value(o.saveStorage, '--save-storage')];
      break;
    case 'author':
      argv = ['author', demo, ...value(o.url, '--url'), ...(o.goals as string[]).flatMap((g) => value(g, '--goal')), ...value(o.steps, '--steps'), ...value(o.vision, '--vision'), ...flag(o.headed, '--headed'), ...value(o.loadStorage, '--load-storage'), ...placementFlags(o.placement), ...flag(o.dryRun, '--dry-run'), ...flag(o.narrate, '--narrate')];
      break;
  }
  return { command: command as JobCommand, demo, argv };
}

const SceneEdit = z
  .object({
    narration: Text.optional(),
    silent: z.boolean().optional(),
    caption: Text.optional(),
    tts: Text.optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
    ai: Text.optional(),
    clear: z.array(z.enum(['caption', 'tts', 'padMs', 'offsetMs', 'ai'])).optional(),
    rename: Name.optional(),
    remove: z.boolean().optional(),
  })
  .strict();

export function sceneArgv(demo: string, id: string, options: unknown): string[] {
  const parsed = SceneEdit.safeParse(options ?? {});
  if (!parsed.success) throw new Error(`scene: ${issuesOf(parsed.error)}`);
  const o = parsed.data;
  if (o.remove === true) return ['scene', demo, id, '--remove'];
  return [
    'scene',
    demo,
    id,
    ...value(o.narration, '--narration'),
    ...flag(o.silent, '--silent'),
    ...value(o.caption, '--caption'),
    ...value(o.tts, '--tts'),
    ...value(o.padMs, '--pad-ms'),
    ...value(o.offsetMs, '--offset-ms'),
    ...value(o.ai, '--ai'),
    ...(o.clear !== undefined && o.clear.length > 0 ? value(o.clear.join(','), '--clear') : []),
    ...value(o.rename, '--rename'),
  ];
}
```

**Change 2:** `tests/ui-commands.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { jobRequest, sceneArgv } from '../src/ui/commands';

describe('jobRequest', () => {
  it('builds the argv of each authoring command', () => {
    expect(jobRequest('run', { demo: 'my-demo', from: 'record', draft: true }).argv).toEqual(['run', 'my-demo', '--from=record', '--draft']);
    expect(jobRequest('new', { demo: 'my-demo', url: 'http://localhost:3000/' }).argv).toEqual(['new', 'my-demo', '--url=http://localhost:3000/']);
    expect(jobRequest('narrate', { demo: 'd', regenerate: ['a', 'b'], samples: 3 }).argv).toEqual(['narrate', 'd', '--samples=3', '--regenerate=a,b']);
    expect(jobRequest('stitch', { demo: 'd', placement: { kind: 'after', scene: 'intro' } }).argv).toEqual(['stitch', 'd', '--after=intro']);
    expect(jobRequest('codegen', { demo: 'd', placement: { kind: 'append' }, noStitch: true }).argv).toEqual(['codegen', 'd', '--append', '--no-stitch']);
    expect(jobRequest('author', { demo: 'd', goals: ['open the menu', '-x'], headed: true }).argv).toEqual([
      'author',
      'd',
      '--goal=open the menu',
      '--goal=-x',
      '--headed',
    ]);
    expect(jobRequest('lint', { demo: 'd' })).toEqual({ command: 'lint', demo: 'd', argv: ['lint', 'd'] });
  });

  it('refuses unknown commands, unknown options and bad values', () => {
    expect(() => jobRequest('doctor', {})).toThrow(/unknown command "doctor"/);
    expect(() => jobRequest('run', { demo: 'd', shell: 'rm' })).toThrow(/run: .*Unrecognized key/);
    expect(() => jobRequest('run', { demo: 'D_1' })).toThrow(/demo: must be kebab-case/);
    expect(() => jobRequest('run', { demo: 'd', from: 'nope' })).toThrow(/from:/);
    expect(() => jobRequest('author', { demo: 'd', goals: [] })).toThrow(/goals:/);
    expect(() => jobRequest('new', { demo: 'd', url: 'javascript:alert(1)' })).toThrow(/url: must start with/);
  });
});

describe('sceneArgv', () => {
  it('builds the argv of pdg scene', () => {
    expect(sceneArgv('d', 'intro', { narration: 'Hi.', padMs: 300, clear: ['caption', 'ai'] })).toEqual([
      'scene',
      'd',
      'intro',
      '--narration=Hi.',
      '--pad-ms=300',
      '--clear=caption,ai',
    ]);
    expect(sceneArgv('d', 'intro', { remove: true, narration: 'ignored' })).toEqual(['scene', 'd', 'intro', '--remove']);
  });

  it('refuses unknown fields', () => {
    expect(() => sceneArgv('d', 'intro', { voice: 'x' })).toThrow(/scene: .*Unrecognized key/);
    expect(() => sceneArgv('d', 'intro', { clear: ['voice'] })).toThrow(/clear\.0/);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-commands.test.ts` ends with `Tests  4 passed (4)`.

---

## Prompt 2: job runner

**Context:** `JobRunner` starts one CLI command at a time in its own process group, keeps its output lines, emits `start`, `line` and `end`, reads the `PDG_RESULT` file when it ends and can cancel it. `runCli` runs a short command (used for scene edits) and returns its outcome. The test uses a small stand-in script instead of `bin/pdg.js`.
**Target Files:** `src/ui/jobs.ts` (new), `tests/ui-jobs.test.ts` (new)

**Change 1:** `src/ui/jobs.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export type JobState = 'running' | 'done' | 'failed' | 'cancelled';

export interface JobInfo {
  id: string;
  command: string;
  demo: string | null;
  argv: string[];
  state: JobState;
  startedAt: string;
  endedAt: string | null;
  exitCode: number | null;
  result: unknown;
  error: string | null;
}

export interface CliOptions {
  root: string;
  cliPath: string;
  nodePath?: string;
}

export interface CliOutcome {
  exitCode: number;
  lines: string[];
  ok: boolean;
  result: unknown;
  error: string | null;
}

const MAX_LINES = 5000;
const KILL_AFTER_MS = 5000;

function resultFile(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-job-')), 'result.json');
}

function readOutcome(file: string, exitCode: number): { ok: boolean; result: unknown; error: string | null } {
  try {
    const outcome = JSON.parse(fs.readFileSync(file, 'utf8')) as { ok: boolean; result?: unknown; error?: string };
    return { ok: outcome.ok && exitCode === 0, result: outcome.result ?? null, error: outcome.error ?? null };
  } catch {
    return { ok: false, result: null, error: exitCode === 0 ? null : `the command ended with exit code ${exitCode}` };
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
}

function spawnCli(opts: CliOptions, argv: string[], file: string): ChildProcess {
  return spawn(opts.nodePath ?? process.execPath, [opts.cliPath, ...argv], {
    cwd: opts.root,
    env: { ...process.env, PDG_RESULT: file, NO_COLOR: '1', FORCE_COLOR: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
}

function splitLines(child: ChildProcess, onLine: (line: string) => void): void {
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream?.setEncoding('utf8');
    stream?.on('data', (chunk: string) => {
      const parts = (rest + chunk).split(/\r\n|\r|\n/);
      rest = parts.pop() ?? '';
      for (const line of parts) onLine(line);
    });
    stream?.on('end', () => {
      if (rest !== '') onLine(rest);
      rest = '';
    });
  }
}

export function runCli(opts: CliOptions, argv: string[]): Promise<CliOutcome> {
  const file = resultFile();
  const child = spawnCli(opts, argv, file);
  const lines: string[] = [];
  splitLines(child, (line) => lines.push(line));
  return new Promise((resolve) => {
    child.on('close', (code) => {
      const exitCode = code ?? 1;
      resolve({ exitCode, lines, ...readOutcome(file, exitCode) });
    });
  });
}

export class BusyError extends Error {}

export class JobRunner extends EventEmitter {
  private readonly opts: CliOptions;
  private readonly keep: number;
  private readonly jobs: JobInfo[] = [];
  private readonly output = new Map<string, string[]>();
  private running: { info: JobInfo; child: ChildProcess; cancelled: boolean } | null = null;
  private counter = 0;

  constructor(opts: CliOptions & { keep?: number }) {
    super();
    this.opts = opts;
    this.keep = opts.keep ?? 20;
  }

  current(): JobInfo | null {
    return this.running?.info ?? null;
  }

  list(): JobInfo[] {
    return [...this.jobs].reverse();
  }

  get(id: string): JobInfo | null {
    return this.jobs.find((j) => j.id === id) ?? null;
  }

  lines(id: string): string[] {
    return this.output.get(id) ?? [];
  }

  start(command: string, demo: string | null, argv: string[]): JobInfo {
    if (this.running !== null) throw new BusyError(`a job is already running: ${this.running.info.command} (${this.running.info.id})`);
    this.counter += 1;
    const info: JobInfo = {
      id: `job-${Date.now()}-${this.counter}`,
      command,
      demo,
      argv,
      state: 'running',
      startedAt: new Date().toISOString(),
      endedAt: null,
      exitCode: null,
      result: null,
      error: null,
    };
    const file = resultFile();
    const child = spawnCli(this.opts, argv, file);
    const lines: string[] = [];
    this.jobs.push(info);
    this.output.set(info.id, lines);
    while (this.jobs.length > this.keep) {
      const old = this.jobs.shift() as JobInfo;
      this.output.delete(old.id);
    }
    this.running = { info, child, cancelled: false };

    splitLines(child, (line) => {
      lines.push(line);
      if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
      this.emit('line', info.id, line);
    });
    child.on('close', (code) => {
      const run = this.running;
      const exitCode = code ?? 1;
      const outcome = readOutcome(file, exitCode);
      info.exitCode = exitCode;
      info.endedAt = new Date().toISOString();
      info.result = outcome.result;
      info.error = outcome.error;
      info.state = run !== null && run.cancelled ? 'cancelled' : outcome.ok ? 'done' : 'failed';
      this.running = null;
      this.emit('end', info);
    });
    this.emit('start', info);
    return info;
  }

  cancel(id: string): boolean {
    const run = this.running;
    if (run === null || run.info.id !== id) return false;
    run.cancelled = true;
    const pid = run.child.pid;
    if (pid === undefined) return false;
    const kill = (signal: NodeJS.Signals): void => {
      try {
        process.kill(-pid, signal);
      } catch {
        // the process group is gone already
      }
    };
    kill('SIGTERM');
    const timer = setTimeout(() => kill('SIGKILL'), KILL_AFTER_MS);
    run.child.on('close', () => clearTimeout(timer));
    return true;
  }
}
```

**Change 2:** `tests/ui-jobs.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BusyError, JobRunner, runCli, type JobInfo } from '../src/ui/jobs';

// A stand-in for bin/pdg.js: what it does is chosen by its first argument.
const FAKE_CLI = `
const fs = require('node:fs');
const [mode] = process.argv.slice(2);
const done = (outcome) => fs.writeFileSync(process.env.PDG_RESULT, JSON.stringify(outcome));
if (mode === 'ok') {
  process.stdout.write('one\\ntwo\\rthree\\n');
  process.stderr.write('warn\\n');
  done({ ok: true, result: { answer: 42 } });
} else if (mode === 'fail') {
  console.error('broken');
  done({ ok: false, error: 'broken' });
  process.exit(1);
} else if (mode === 'sleep') {
  console.log('sleeping');
  setTimeout(() => done({ ok: true, result: null }), 30000);
}
`;

function fakeCli(): { root: string; cliPath: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-jobs-'));
  const cliPath = path.join(root, 'fake-cli.js');
  fs.writeFileSync(cliPath, FAKE_CLI);
  return { root, cliPath };
}

const ended = (runner: JobRunner): Promise<JobInfo> => new Promise((resolve) => runner.once('end', resolve));

describe('JobRunner', () => {
  it('runs a command, keeps its lines and reads its result', async () => {
    const runner = new JobRunner(fakeCli());
    const seen: string[] = [];
    runner.on('line', (_id: string, line: string) => seen.push(line));
    const job = runner.start('lint', 'demo-a', ['ok']);
    expect(job.state).toBe('running');
    expect(runner.current()?.id).toBe(job.id);
    const info = await ended(runner);
    expect(info.state).toBe('done');
    expect(info.exitCode).toBe(0);
    expect(info.result).toEqual({ answer: 42 });
    expect([...runner.lines(job.id)].sort()).toEqual(['one', 'three', 'two', 'warn']);
    expect(seen.length).toBe(4);
    expect(runner.current()).toBeNull();
  });

  it('reports a failed command with its error', async () => {
    const runner = new JobRunner(fakeCli());
    runner.start('lint', 'demo-a', ['fail']);
    const info = await ended(runner);
    expect(info.state).toBe('failed');
    expect(info.error).toBe('broken');
  });

  it('allows one job at a time and cancels the running one', async () => {
    const runner = new JobRunner(fakeCli());
    const job = runner.start('run', 'demo-a', ['sleep']);
    expect(() => runner.start('lint', 'demo-a', ['ok'])).toThrow(BusyError);
    await new Promise((r) => setTimeout(r, 300));
    expect(runner.cancel('other')).toBe(false);
    expect(runner.cancel(job.id)).toBe(true);
    const info = await ended(runner);
    expect(info.state).toBe('cancelled');
    expect(runner.list()[0].id).toBe(job.id);
  });

  it('keeps only the most recent jobs', async () => {
    const runner = new JobRunner({ ...fakeCli(), keep: 2 });
    for (let i = 0; i < 3; i++) {
      runner.start('lint', null, ['ok']);
      await ended(runner);
    }
    expect(runner.list()).toHaveLength(2);
  });
});

describe('runCli', () => {
  it('returns the outcome of a short command', async () => {
    const outcome = await runCli(fakeCli(), ['ok']);
    expect(outcome).toMatchObject({ exitCode: 0, ok: true, result: { answer: 42 }, error: null });
    const failed = await runCli(fakeCli(), ['fail']);
    expect(failed).toMatchObject({ exitCode: 1, ok: false, error: 'broken' });
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-jobs.test.ts` ends with `Tests  5 passed (5)`.

---

## Prompt 3: file watcher

**Context:** Reports changes of a spec, a demo config or `pdg.config.json` made outside the interface (CLI, editor, git), so the interface can reload. Changes are debounced per file kind and demo.
**Target Files:** `src/ui/watch.ts` (new), `tests/ui-watch.test.ts` (new)

**Change 1:** `src/ui/watch.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CONFIG_FILE, DEMO_CONFIG_FILE } from '../config-loader';

export interface ProjectChange {
  kind: 'spec' | 'config';
  demo: string | null;
}

export function classifyChange(relativeToDemos: string | null, rootFile: string | null): ProjectChange | null {
  if (rootFile !== null) return rootFile === CONFIG_FILE ? { kind: 'config', demo: null } : null;
  if (relativeToDemos === null) return null;
  const parts = relativeToDemos.split(/[\\/]/);
  if (parts.length !== 2) return null;
  const [demo, file] = parts;
  if (file === `${demo}.spec.ts`) return { kind: 'spec', demo };
  if (file === DEMO_CONFIG_FILE) return { kind: 'config', demo };
  return null;
}

export function watchProject(root: string, onChange: (change: ProjectChange) => void, debounceMs: number = 150): () => void {
  const timers = new Map<string, NodeJS.Timeout>();
  const report = (change: ProjectChange | null): void => {
    if (change === null) return;
    const key = `${change.kind}:${change.demo ?? ''}`;
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        onChange(change);
      }, debounceMs),
    );
  };
  const watchers: fs.FSWatcher[] = [];
  watchers.push(fs.watch(root, (_event, file) => report(classifyChange(null, file === null ? null : String(file)))));
  const demos = path.join(root, 'demos');
  if (fs.existsSync(demos)) {
    watchers.push(fs.watch(demos, { recursive: true }, (_event, file) => report(classifyChange(file === null ? null : String(file), null))));
  }
  return () => {
    for (const w of watchers) w.close();
    for (const t of timers.values()) clearTimeout(t);
  };
}
```

**Change 2:** `tests/ui-watch.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { classifyChange, watchProject, type ProjectChange } from '../src/ui/watch';

describe('classifyChange', () => {
  it('knows specs and config files and ignores the rest', () => {
    expect(classifyChange('my-demo/my-demo.spec.ts', null)).toEqual({ kind: 'spec', demo: 'my-demo' });
    expect(classifyChange('my-demo/demo.config.json', null)).toEqual({ kind: 'config', demo: 'my-demo' });
    expect(classifyChange(null, 'pdg.config.json')).toEqual({ kind: 'config', demo: null });
    expect(classifyChange('my-demo/notes.txt', null)).toBeNull();
    expect(classifyChange('my-demo', null)).toBeNull();
    expect(classifyChange(null, 'package.json')).toBeNull();
  });
});

describe('watchProject', () => {
  it('reports a changed spec once', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-watch-'));
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    const changes: ProjectChange[] = [];
    const stop = watchProject(root, (c) => changes.push(c), 50);
    try {
      await new Promise((r) => setTimeout(r, 100));
      fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'a');
      fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'b');
      await new Promise((r) => setTimeout(r, 400));
      expect(changes).toEqual([{ kind: 'spec', demo: 'demo-a' }]);
    } finally {
      stop();
    }
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-watch.test.ts` ends with `Tests  2 passed (2)`.

---

## Prompt 4: data for the interface

**Context:** `previewData` is split out of `previewStage` so the server can return the preview as JSON (the HTML file is unchanged). `sceneListOf` lists the scene markers of a spec with their fields, or why a marker cannot be edited by `pdg scene`. `src/ui/http.ts` holds the HTTP helpers (JSON answers, JSON bodies, files with `Range`, server-sent events, a path guard); `src/ui/data.ts` reads and writes demos, specs and settings for the API.
**Target Files:** `src/stages/preview.ts`, `src/ast/scene-edit.ts`, `src/ui/http.ts` (new), `src/ui/data.ts` (new)

**Change 1:** `src/stages/preview.ts`
Identifier: the block that starts near line 3 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { renderPreviewHtml } from '../preview';
import { lintDemo } from './lint';
import { DurationsFileSchema, NarrationFileSchema, TimelineFileSchema, type Config } from '../schemas/index';
```
Replace with:
```ts
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { renderPreviewHtml, type PreviewData } from '../preview';
import { lintDemo } from './lint';
import { DurationsFileSchema, NarrationFileSchema, TimelineFileSchema, type Config } from '../schemas/index';
```

**Change 2:** `src/stages/preview.ts`
Identifier: the block that starts near line 12 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

export function previewStage(demo: string, opts: PreviewOptions = {}): string {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
```
Replace with:
```ts
}

export function previewData(demo: string, opts: PreviewOptions = {}): PreviewData {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
```

**Change 3:** `src/stages/preview.ts`
Identifier: the block that starts near line 28 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      : null;

  const html = renderPreviewHtml({
    demo,
    narration: readJson(narrationPath, NarrationFileSchema),
```
Replace with:
```ts
      : null;

  return {
    demo,
    narration: readJson(narrationPath, NarrationFileSchema),
```

**Change 4:** `src/stages/preview.ts`
Identifier: the block that starts near line 36 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    video,
    syncOffsetMs: config.syncOffsetMs,
  });
  const file = path.join(dir, 'preview.html');
  fs.writeFileSync(file, html);
  return file;
```
Replace with:
```ts
    video,
    syncOffsetMs: config.syncOffsetMs,
  };
}

export function previewStage(demo: string, opts: PreviewOptions = {}): string {
  const file = path.join(buildDir(demo, opts.root ?? process.cwd()), 'preview.html');
  const html = renderPreviewHtml(previewData(demo, opts));
  fs.writeFileSync(file, html);
  return file;
```

**Change 5:** `src/ast/scene-edit.ts`
Identifier: the block that starts near line 138 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  return { text: out, statement: null };
}
```
Replace with:
```ts
  return { text: out, statement: null };
}

export interface SceneEntry {
  id: string;
  line: number;
  editable: boolean;
  fields: SceneFields | null;
  reason: string | null;
}

export function sceneListOf(source: string, file: string): SceneEntry[] {
  const spec = parseSpec(source, file);
  const out: SceneEntry[] = [];
  for (const statement of spec.statements) {
    const id = markerIdOf(statement);
    if (id === null) continue;
    const line = statement.loc.start.line as number;
    try {
      out.push({ id, line, editable: true, fields: sceneFields(statement, id), reason: null });
    } catch (e) {
      out.push({ id, line, editable: false, fields: null, reason: (e as Error).message });
    }
  }
  return out;
}
```

**Change 6:** `src/ui/http.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as path from 'node:path';

export class HttpError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = { error: message, ...extra };
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

export async function readJsonBody(req: IncomingMessage, limit: number = 2 * 1024 * 1024): Promise<unknown> {
  const type = req.headers['content-type'] ?? '';
  if (!type.startsWith('application/json')) throw new HttpError(415, 'send the body as application/json');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'the body is too large');
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'the body is not valid JSON');
  }
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.srt': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
};

export function contentType(file: string): string {
  return TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export function insideDir(dir: string, relative: string): string | null {
  const base = path.resolve(dir);
  const file = path.resolve(base, relative);
  return file === base || !file.startsWith(base + path.sep) ? null : file;
}

export function serveFile(req: IncomingMessage, res: ServerResponse, file: string): void {
  const size = fs.statSync(file).size;
  const type = contentType(file);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range !== null && (range[1] !== '' || range[2] !== '')) {
    let start = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? size - 1 : Number(range[2]);
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'content-type': type,
      'content-length': end - start + 1,
      'content-range': `bytes ${start}-${end}/${size}`,
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

export function openEvents(res: ServerResponse): (event: string, data: unknown) => void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  res.write(': connected\n\n');
  return (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}
```

**Change 7:** `src/ui/data.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSource, type OutlineItem } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { fileHash } from '../ast/source';
import {
  demoConfigFile,
  globalConfigFile,
  loadConfig,
  readConfigFile,
  writeConfigFile,
} from '../config-loader';
import { buildDir } from '../io';
import type { PreviewData } from '../preview';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { maskSecrets } from '../stages/config-show';
import { previewData } from '../stages/preview';
import { specFile } from '../project';
import { HttpError } from './http';

export interface DemoSummary {
  name: string;
  hasSpec: boolean;
  hasConfig: boolean;
  video: string | null;
}

export interface DemoDetail {
  name: string;
  file: string;
  text: string;
  fileHash: string;
  items: OutlineItem[];
  scenes: SceneEntry[];
  parseError: string | null;
}

export interface ConfigData {
  global: Record<string, unknown> | null;
  demo: Record<string, unknown> | null;
  effective: unknown;
  error: string | null;
}

function videoOf(dir: string): string | null {
  for (const name of ['demo.mp4', 'demo.draft.mp4']) if (fs.existsSync(path.join(dir, name))) return name;
  return null;
}

export function assertDemo(root: string, demo: string): string {
  if (!SCENE_ID_PATTERN.test(demo)) throw new HttpError(400, `invalid demo name "${demo}"`);
  const file = specFile(demo, root);
  if (!fs.existsSync(path.dirname(file))) throw new HttpError(404, `demo "${demo}" not found`);
  return file;
}

export function listDemos(root: string): DemoSummary[] {
  const dir = path.join(root, 'demos');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => SCENE_ID_PATTERN.test(name) && fs.statSync(path.join(dir, name)).isDirectory())
    .sort()
    .map((name) => ({
      name,
      hasSpec: fs.existsSync(specFile(name, root)),
      hasConfig: fs.existsSync(demoConfigFile(name, root)),
      video: videoOf(buildDir(name, root)),
    }));
}

export function demoDetail(root: string, demo: string): DemoDetail {
  const file = assertDemo(root, demo);
  if (!fs.existsSync(file)) throw new HttpError(404, `demos/${demo}/${demo}.spec.ts not found`);
  const text = fs.readFileSync(file, 'utf8');
  const base = { name: demo, file: path.relative(root, file), text, fileHash: fileHash(text) };
  try {
    return { ...base, items: outlineSource(text, file).items, scenes: sceneListOf(text, file), parseError: null };
  } catch (e) {
    return { ...base, items: [], scenes: [], parseError: (e as Error).message };
  }
}

export function saveSpec(root: string, demo: string, text: string, basedOn: string): { fileHash: string } {
  const file = assertDemo(root, demo);
  const current = fs.existsSync(file) ? fileHash(fs.readFileSync(file, 'utf8')) : null;
  if (current !== basedOn) {
    throw new HttpError(409, 'the spec changed since you opened it; reload it first', { fileHash: current });
  }
  try {
    outlineSource(text, file);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  fs.writeFileSync(file, text);
  return { fileHash: fileHash(text) };
}

export function configData(root: string, demo: string | null): ConfigData {
  if (demo !== null) assertDemo(root, demo);
  try {
    return {
      global: readConfigFile(globalConfigFile(root)),
      demo: demo === null ? null : readConfigFile(demoConfigFile(demo, root)),
      effective: maskSecrets(loadConfig(root, demo ?? undefined)),
      error: null,
    };
  } catch (e) {
    return { global: null, demo: null, effective: null, error: (e as Error).message };
  }
}

export function saveConfig(root: string, scope: unknown, demo: unknown, settings: unknown): ConfigData {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new HttpError(400, 'settings must be a JSON object');
  }
  try {
    if (scope === 'global') {
      writeConfigFile(globalConfigFile(root), 'global', settings as Record<string, unknown>);
      return configData(root, null);
    }
    if (scope === 'demo' && typeof demo === 'string') {
      assertDemo(root, demo);
      writeConfigFile(demoConfigFile(demo, root), 'demo', settings as Record<string, unknown>);
      return configData(root, demo);
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  throw new HttpError(400, 'scope must be "global", or "demo" with a demo name');
}

export function previewOf(root: string, demo: string): PreviewData | null {
  assertDemo(root, demo);
  if (!fs.existsSync(path.join(buildDir(demo, root), 'narration.json'))) return null;
  return previewData(demo, { root });
}
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/preview.test.ts tests/scene-edit.test.ts` ends with `Tests  14 passed (14)`.

---

## Prompt 5: the server and pdg ui

**Context:** The HTTP server with every route of `docs/ui.md`, the local-only checks, the static files of `ui/dist/` (or a placeholder page) and `pdg ui`. The test starts the server on a free port with a temporary project and runs real CLI commands through it.
**Target Files:** `src/ui/server.ts` (new), `src/cli.ts`, `tests/ui-server.test.ts` (new)

**Change 1:** `src/ui/server.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { renderConfigSchema } from '../config-docs';
import { buildDir } from '../io';
import { jobRequest, sceneArgv } from './commands';
import { configData, demoDetail, listDemos, previewOf, saveConfig, saveSpec, assertDemo } from './data';
import { HttpError, insideDir, openEvents, readJsonBody, sendJson, serveFile } from './http';
import { BusyError, JobRunner, runCli, type CliOptions, type JobInfo } from './jobs';
import { watchProject, type ProjectChange } from './watch';

export interface UiServerOptions {
  root: string;
  cliPath: string;
  staticDir: string;
  nodePath?: string;
  watch?: boolean;
}

export interface UiServer {
  server: http.Server;
  runner: JobRunner;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const PLACEHOLDER = [
  '<!doctype html>',
  '<html lang="en"><head><meta charset="utf-8"><title>pdg ui</title></head>',
  '<body style="font-family:sans-serif;margin:24px">',
  '<h1>pdg ui</h1>',
  '<p>The server is running, but the user interface is not built yet. The API is under <code>/api/</code>.</p>',
  '</body></html>',
  '',
].join('\n');

function hostName(host: string | undefined): string | null {
  if (host === undefined) return null;
  const match = /^(\[[^\]]+\]|[^:]+)(:\d+)?$/.exec(host);
  return match === null ? null : match[1].toLowerCase();
}

export function checkLocalRequest(req: http.IncomingMessage): void {
  const host = hostName(req.headers.host);
  if (host === null || !LOCAL_HOSTS.has(host)) throw new HttpError(403, 'pdg ui only answers requests for localhost');
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== 'null') {
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host;
    } catch {
      originHost = null;
    }
    if (originHost !== req.headers.host) throw new HttpError(403, 'requests from other sites are refused');
  } else if (origin === 'null') {
    throw new HttpError(403, 'requests from other sites are refused');
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'requests from other sites are refused');
}

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, params: string[], url: URL) => Promise<void> | void;

export function createUiServer(opts: UiServerOptions): UiServer {
  const cli: CliOptions = { root: opts.root, cliPath: opts.cliPath, nodePath: opts.nodePath };
  const runner = new JobRunner(cli);
  const watchClients = new Set<(event: string, data: unknown) => void>();
  const openStreams = new Set<http.ServerResponse>();
  let stopWatching: (() => void) | null = null;

  const busyFor = (demo: string): void => {
    const job = runner.current();
    if (job !== null && job.demo === demo) {
      throw new HttpError(409, `a ${job.command} job is running for ${demo}; wait for it or cancel it`, { job: job.id });
    }
  };

  const routes: [string, RegExp, Handler][] = [
    ['GET', /^\/api\/health$/, (_q, res) => sendJson(res, 200, { ok: true, root: opts.root })],
    ['GET', /^\/api\/schema$/, (_q, res) => sendJson(res, 200, JSON.parse(renderConfigSchema()))],
    ['GET', /^\/api\/demos$/, (_q, res) => sendJson(res, 200, listDemos(opts.root))],
    ['GET', /^\/api\/demos\/([^/]+)$/, (_q, res, p) => sendJson(res, 200, demoDetail(opts.root, p[0]))],
    [
      'PUT',
      /^\/api\/demos\/([^/]+)\/spec$/,
      async (req, res, p) => {
        const body = (await readJsonBody(req)) as { text?: unknown; basedOn?: unknown };
        if (typeof body.text !== 'string' || typeof body.basedOn !== 'string') {
          throw new HttpError(400, 'send { "text": "...", "basedOn": "<fileHash>" }');
        }
        busyFor(p[0]);
        sendJson(res, 200, saveSpec(opts.root, p[0], body.text, body.basedOn));
      },
    ],
    [
      'POST',
      /^\/api\/demos\/([^/]+)\/scenes\/([^/]+)$/,
      async (req, res, p) => {
        assertDemo(opts.root, p[0]);
        let argv: string[];
        try {
          argv = sceneArgv(p[0], p[1], await readJsonBody(req));
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(400, (e as Error).message);
        }
        busyFor(p[0]);
        const outcome = await runCli(cli, argv);
        if (!outcome.ok) throw new HttpError(400, outcome.error ?? outcome.lines.join('\n'));
        sendJson(res, 200, { result: outcome.result, detail: demoDetail(opts.root, p[0]) });
      },
    ],
    ['GET', /^\/api\/demos\/([^/]+)\/preview$/, (_q, res, p) => sendJson(res, 200, { preview: previewOf(opts.root, p[0]) })],
    [
      'GET',
      /^\/api\/demos\/([^/]+)\/files\/(.+)$/,
      (req, res, p) => {
        assertDemo(opts.root, p[0]);
        const file = insideDir(buildDir(p[0], opts.root), decodeURIComponent(p[1]));
        if (file === null || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'file not found');
        serveFile(req, res, file);
      },
    ],
    [
      'GET',
      /^\/api\/config$/,
      (_q, res, _p, url) => sendJson(res, 200, configData(opts.root, url.searchParams.get('demo'))),
    ],
    [
      'PUT',
      /^\/api\/config$/,
      async (req, res) => {
        const body = (await readJsonBody(req)) as { scope?: unknown; demo?: unknown; settings?: unknown };
        sendJson(res, 200, saveConfig(opts.root, body.scope, body.demo, body.settings));
      },
    ],
    ['GET', /^\/api\/jobs$/, (_q, res) => sendJson(res, 200, { current: runner.current(), jobs: runner.list() })],
    [
      'POST',
      /^\/api\/jobs$/,
      async (req, res) => {
        const body = (await readJsonBody(req)) as { command?: unknown; options?: unknown };
        let request;
        try {
          request = jobRequest(String(body.command), body.options);
        } catch (e) {
          throw new HttpError(400, (e as Error).message);
        }
        try {
          sendJson(res, 202, runner.start(request.command, request.demo, request.argv));
        } catch (e) {
          if (e instanceof BusyError) throw new HttpError(409, e.message);
          throw e;
        }
      },
    ],
    [
      'GET',
      /^\/api\/jobs\/([^/]+)$/,
      (_q, res, p) => {
        const job = runner.get(p[0]);
        if (job === null) throw new HttpError(404, 'job not found');
        sendJson(res, 200, { ...job, lines: runner.lines(p[0]) });
      },
    ],
    [
      'GET',
      /^\/api\/jobs\/([^/]+)\/events$/,
      (req, res, p) => {
        const job = runner.get(p[0]);
        if (job === null) throw new HttpError(404, 'job not found');
        const send = openEvents(res);
        for (const line of runner.lines(p[0])) send('line', line);
        if (job.state !== 'running') {
          send('end', job);
          res.end();
          return;
        }
        openStreams.add(res);
        const onLine = (id: string, line: string): void => {
          if (id === job.id) send('line', line);
        };
        const onEnd = (info: JobInfo): void => {
          if (info.id !== job.id) return;
          send('end', info);
          res.end();
        };
        const stop = (): void => {
          runner.off('line', onLine);
          runner.off('end', onEnd);
          openStreams.delete(res);
        };
        runner.on('line', onLine);
        runner.on('end', onEnd);
        res.on('close', stop);
        req.on('close', stop);
      },
    ],
    [
      'POST',
      /^\/api\/jobs\/([^/]+)\/cancel$/,
      async (req, res, p) => {
        await readJsonBody(req);
        if (runner.get(p[0]) === null) throw new HttpError(404, 'job not found');
        sendJson(res, 200, { cancelled: runner.cancel(p[0]) });
      },
    ],
    [
      'GET',
      /^\/api\/watch$/,
      (req, res) => {
        const send = openEvents(res);
        watchClients.add(send);
        openStreams.add(res);
        const stop = (): void => {
          watchClients.delete(send);
          openStreams.delete(res);
        };
        req.on('close', stop);
        res.on('close', stop);
      },
    ],
  ];

  runner.on('start', (info: JobInfo) => {
    for (const send of watchClients) send('job', info);
  });
  runner.on('end', (info: JobInfo) => {
    for (const send of watchClients) send('job', info);
  });

  const serveStatic = (req: http.IncomingMessage, res: http.ServerResponse, url: URL): void => {
    const index = path.join(opts.staticDir, 'index.html');
    if (!fs.existsSync(index)) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PLACEHOLDER);
      return;
    }
    const file = insideDir(opts.staticDir, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
    serveFile(req, res, file !== null && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index);
  };

  const server = http.createServer((req, res) => {
    const handle = async (): Promise<void> => {
      checkLocalRequest(req);
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method not allowed');
        serveStatic(req, res, url);
        return;
      }
      let pathMatched = false;
      for (const [method, pattern, handler] of routes) {
        const match = pattern.exec(url.pathname);
        if (match === null) continue;
        pathMatched = true;
        if (method !== req.method) continue;
        await handler(req, res, match.slice(1), url);
        return;
      }
      throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'method not allowed' : 'not found');
    };
    handle().catch((e: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (e instanceof HttpError) sendJson(res, e.status, e.body);
      else sendJson(res, 500, { error: (e as Error).message });
    });
  });

  return {
    server,
    runner,
    listen(port: number): Promise<number> {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
          if (opts.watch !== false) {
            stopWatching = watchProject(opts.root, (change: ProjectChange) => {
              for (const send of watchClients) send('change', change);
            });
          }
          resolve((server.address() as AddressInfo).port);
        });
      });
    },
    close(): Promise<void> {
      stopWatching?.();
      const job = runner.current();
      if (job !== null) runner.cancel(job.id);
      for (const res of openStreams) res.end();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
```

**Change 2:** `src/cli.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { Command } from 'commander';
import { loadConfig } from './config-loader';
```
Replace with:
```ts
import * as path from 'node:path';
import { Command } from 'commander';
import { loadConfig } from './config-loader';
```

**Change 3:** `src/cli.ts`
Identifier: the block that starts near line 4 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { formatMigrate, migrateConfigs } from './config-migrate';
import { setResult, writeResultFile } from './result-file';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { buildDir } from './io';
```
Replace with:
```ts
import { formatMigrate, migrateConfigs } from './config-migrate';
import { setResult, writeResultFile } from './result-file';
import { createUiServer } from './ui/server';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { buildDir } from './io';
```

**Change 4:** `src/cli.ts`
Identifier: the block that starts near line 633 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts

program
  .command('doctor')
  .description('check the environment')
```
Replace with:
```ts

program
  .command('ui')
  .description('start the local web interface on http://127.0.0.1:<port>/ (Ctrl-C stops it)')
  .option('--port <n>', 'port to listen on', '4321')
  .action(async (options: { port: string }) => {
    const port = Number(options.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be a number from 0 to 65535');
    const ui = createUiServer({
      root: process.cwd(),
      cliPath: path.resolve(__dirname, '..', 'bin', 'pdg.js'),
      staticDir: path.resolve(__dirname, '..', 'ui', 'dist'),
    });
    const actual = await ui.listen(port);
    console.log(`pdg ui: http://127.0.0.1:${actual}/  (Ctrl-C stops it)`);
    await new Promise<void>((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
    await ui.close();
  });

program
  .command('doctor')
  .description('check the environment')
```

**Change 5:** `tests/ui-server.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileHash } from '../src/ast/source';
import { createUiServer, type UiServer } from '../src/ui/server';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('demo-a', async ({ page, demo }) => {",
  "  await page.goto('http://app.test/');",
  "  await demo.scene('intro', 'Open the app.');",
  "  await page.getByRole('button', { name: 'Go' }).click();",
  "  await demo.scene('details', null, { ai: { hint: 'x' } });",
  '  await demo.end();',
  '});',
  '',
].join('\n');

let root: string;
let ui: UiServer;
let base: string;
let port: number;

function request(
  method: string,
  url: string,
  opts: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string; json: () => any }> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const headers: Record<string, string> = { ...(data !== undefined ? { 'content-type': 'application/json' } : {}), ...opts.headers };
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-ui-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), SPEC);
  fs.mkdirSync(path.join(root, '.build', 'demo-a'), { recursive: true });
  fs.writeFileSync(path.join(root, '.build', 'demo-a', 'demo.mp4'), '0123456789');
  ui = createUiServer({
    root,
    cliPath: path.join(process.cwd(), 'bin', 'pdg.js'),
    staticDir: path.join(root, 'no-ui'),
    watch: false,
  });
  port = await ui.listen(0);
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await ui.close();
});

describe('pdg ui server', () => {
  it('lists demos and returns a demo with its scenes', async () => {
    expect((await request('GET', '/api/demos')).json()).toEqual([{ name: 'demo-a', hasSpec: true, hasConfig: false, video: 'demo.mp4' }]);
    const detail = (await request('GET', '/api/demos/demo-a')).json();
    expect(detail.fileHash).toBe(fileHash(SPEC));
    expect(detail.scenes.map((s: { id: string; editable: boolean }) => [s.id, s.editable])).toEqual([
      ['intro', true],
      ['details', false],
    ]);
    expect(detail.scenes[0].fields).toEqual({ id: 'intro', narration: 'Open the app.' });
    expect((await request('GET', '/api/demos/nope')).status).toBe(404);
  });

  it('edits a scene through pdg scene', async () => {
    const res = await request('POST', '/api/demos/demo-a/scenes/intro', { body: { narration: 'Start here.', padMs: 300 } });
    expect(res.status).toBe(200);
    expect(res.json().detail.scenes[0].fields).toEqual({ id: 'intro', narration: 'Start here.', padMs: 300 });
    const refused = await request('POST', '/api/demos/demo-a/scenes/details', { body: { narration: 'x' } });
    expect(refused.status).toBe(400);
    expect(refused.json().error).toMatch(/edit it by hand/);
  });

  it('saves the raw spec only when it is unchanged and parses', async () => {
    const detail = (await request('GET', '/api/demos/demo-a')).json();
    expect((await request('PUT', '/api/demos/demo-a/spec', { body: { text: SPEC, basedOn: 'stale' } })).status).toBe(409);
    expect((await request('PUT', '/api/demos/demo-a/spec', { body: { text: 'test(', basedOn: detail.fileHash } })).status).toBe(400);
    const saved = await request('PUT', '/api/demos/demo-a/spec', { body: { text: SPEC, basedOn: detail.fileHash } });
    expect(saved.json()).toEqual({ fileHash: fileHash(SPEC) });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toBe(SPEC);
  });

  it('reads and writes config files and serves the schema', async () => {
    const saved = await request('PUT', '/api/config', { body: { scope: 'demo', demo: 'demo-a', settings: { padMs: 700 } } });
    expect(saved.status).toBe(200);
    expect(saved.json().demo).toEqual({ padMs: 700 });
    expect(saved.json().effective.padMs).toBe(700);
    const bad = await request('PUT', '/api/config', { body: { scope: 'global', settings: { padMs: -1 } } });
    expect(bad.status).toBe(400);
    expect(bad.json().error).toMatch(/invalid settings/);
    expect((await request('GET', '/api/config')).json().effective.padMs).toBe(400);
    expect((await request('GET', '/api/schema')).json().title).toBe('pdg settings');
  });

  it('serves build files with ranges and refuses paths outside the build folder', async () => {
    const part = await request('GET', '/api/demos/demo-a/files/demo.mp4', { headers: { range: 'bytes=2-4' } });
    expect(part.status).toBe(206);
    expect(part.text).toBe('234');
    expect(part.headers['content-range']).toBe('bytes 2-4/10');
    expect((await request('GET', '/api/demos/demo-a/files/..%2F..%2Fdemos%2Fdemo-a%2Fdemo-a.spec.ts')).status).toBe(404);
    expect((await request('GET', '/api/demos/demo-a/preview')).json()).toEqual({ preview: null });
  });

  it('runs a job, streams its lines and keeps its result', async () => {
    const started = await request('POST', '/api/jobs', { body: { command: 'lint', options: { demo: 'demo-a' } } });
    expect(started.status).toBe(202);
    const id = started.json().id;
    const events = await request('GET', `/api/jobs/${id}/events`);
    expect(events.headers['content-type']).toBe('text/event-stream');
    expect(events.text).toContain('event: line');
    expect(events.text).toContain('event: end');
    const job = (await request('GET', `/api/jobs/${id}`)).json();
    expect(job.state).toBe('failed');
    expect(job.error).toMatch(/narration\.json not found/);
    expect(job.lines.join('\n')).toMatch(/narration\.json not found/);
    expect((await request('POST', '/api/jobs', { body: { command: 'doctor' } })).status).toBe(400);
  });

  it('only answers local, same-origin JSON requests', async () => {
    expect((await request('GET', '/api/demos', { headers: { host: 'evil.example:80' } })).status).toBe(403);
    expect((await request('GET', '/api/demos', { headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect((await request('GET', '/api/demos', { headers: { origin: base } })).status).toBe(200);
    const plain = await request('PUT', '/api/config', { headers: { 'content-type': 'text/plain' } });
    expect(plain.status).toBe(415);
    expect((await request('OPTIONS', '/api/jobs')).status).toBe(405);
    expect((await request('GET', '/api/nope')).status).toBe(404);
  });

  it('serves a placeholder page while the interface is not built', async () => {
    const page = await request('GET', '/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('the user interface is not built yet');
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-server.test.ts` ends with `Tests  8 passed (8)`. Then start `node bin/pdg.js ui --port 4399` in a second terminal: it prints `pdg ui: http://127.0.0.1:4399/  (Ctrl-C stops it)`; `curl -s http://127.0.0.1:4399/api/health` prints `{"ok":true,"root":"<your repository path>"}`; `curl -s -H "Host: example.com" http://127.0.0.1:4399/api/demos` prints `{"error":"pdg ui only answers requests for localhost"}`. Stop the server with Ctrl-C.

---

## Prompt 6: documentation

**Context:** `docs/ui.md` documents `pdg ui`, the safety rules and the whole API (the contract for UI-3); README and runbook link it.
**Target Files:** `docs/ui.md` (new), `README.md`, `docs/runbook.md`

**Change 1:** `docs/ui.md`
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# Local web interface: `pdg ui`

```
node bin/pdg.js ui              # http://127.0.0.1:4321/
node bin/pdg.js ui --port 5000
```

The server runs on your machine only. It answers requests for `127.0.0.1`, `localhost` and `[::1]`, refuses requests from other web sites (an `Origin` that is not its own, or `Sec-Fetch-Site: cross-site`) and accepts request bodies only as `application/json`. Ctrl-C stops it and cancels a running job.

Everything the interface changes is a file of the repository (the spec, `pdg.config.json`, `demos/<demo>/demo.config.json`); the CLI and your editor keep working next to it, and `git diff` shows every change. Commands run as `node bin/pdg.js <command>` in a child process, exactly as from the terminal.

Until the interface is built (UI-3), `/` shows a placeholder page; the API below works.

## API

All answers are JSON. An error is `{ "error": "<message>" }` with status 400 (bad request), 403 (not local), 404, 409 (conflict or busy), 413, 415 or 500.

| Method and path | Body | Answer |
|---|---|---|
| `GET /api/health` | | `{ ok, root }` |
| `GET /api/schema` | | the JSON schema of the settings (`pdg.config.schema.json`) |
| `GET /api/demos` | | `[{ name, hasSpec, hasConfig, video }]`; `video` is `demo.mp4`, `demo.draft.mp4` or `null` |
| `GET /api/demos/<demo>` | | `{ name, file, text, fileHash, items, scenes, parseError }`: the spec text, its outline items (as `pdg outline --json`) and its scene markers `[{ id, line, editable, fields, reason }]` |
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
| `GET /api/demos/<demo>/files/<path>` | | a file of `.build/<demo>/` (video, audio, captions, logs); supports `Range` for seeking |
| `GET /api/config?demo=<demo>` | | `{ global, demo, effective, error }`: the two files as written and the merged settings with API keys masked; `error` when a file is broken |
| `PUT /api/config` | `{ scope: "global" }` or `{ scope: "demo", demo }`, plus `settings` | writes the file (with `$schema` first) and answers like `GET /api/config`; 400 with the invalid settings named |
| `GET /api/jobs` | | `{ current, jobs }` (most recent first, the last 20) |
| `POST /api/jobs` | `{ command, options }` | 202 with the job; 409 while another job runs |
| `GET /api/jobs/<id>` | | the job with its output `lines` |
| `GET /api/jobs/<id>/events` | | server-sent events: `line` (one output line; the earlier lines first), then `end` (the job) |
| `POST /api/jobs/<id>/cancel` | `{}` | `{ cancelled }`; the command and every program it started are stopped |
| `GET /api/watch` | | server-sent events: `change` `{ kind: "spec" \| "config", demo }` when a file changes on disk, `job` when a job starts or ends |

A job is `{ id, command, demo, argv, state, startedAt, endedAt, exitCode, result, error }`; `state` is `running`, `done`, `failed` or `cancelled`; `result` is what the command wrote to `PDG_RESULT` (see `docs/runbook.md`).

While a job runs for a demo, `PUT .../spec` and `POST .../scenes/...` for that demo answer 409.

## Job commands and their options

`demo` is required everywhere. `placement` is `{ "kind": "append" }`, `{ "kind": "after", "scene": "<id>" }` or `{ "kind": "replace", "scene": "<id>" }`. Unknown options are refused.

| command | options (CLI flag) |
|---|---|
| `new` | `url` |
| `run` | `from`, `to`, `force`, `mock`, `draft`, `headed`, `narrate` |
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
| `narrate` | `level`, `dryRun`, `samples`, `regenerate` (list of scene ids), `rewrite` |
| `stitch` | `placement`, `dryRun` |
| `codegen` | `url`, `placement`, `noStitch`, `dryRun`, `loadStorage`, `saveStorage` |
| `author` | `url`, `goals` (list, at least one), `steps`, `vision`, `headed`, `loadStorage`, `placement`, `dryRun`, `narrate` |

`codegen` and `author --headed` open a browser window on your desktop, as from the terminal. A command never asks a question: when the spec already has statements, `stitch`, `codegen` and `author` need a `placement`.

Example:

```
curl -s -X POST -H 'content-type: application/json' \
  -d '{"command":"run","options":{"demo":"my-demo","draft":true}}' http://127.0.0.1:4321/api/jobs
curl -sN http://127.0.0.1:4321/api/jobs/<id>/events
```
````

**Change 2:** `README.md`
Identifier: the block that starts near line 36 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
- `docs/runbook.md`: commands, files, troubleshooting, pre-publish checklist
- `docs/security.md`: secrets and personal data
- `docs/acceptance.md`: Phase 1 acceptance and sign-off

```
Replace with:
```markdown
- `docs/runbook.md`: commands, files, troubleshooting, pre-publish checklist
- `docs/security.md`: secrets and personal data
- `docs/ui.md`: the local web interface (`pdg ui`) and its API
- `docs/acceptance.md`: Phase 1 acceptance and sign-off

```

**Change 3:** `docs/runbook.md`
Identifier: the block that starts near line 26 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| Change one scene marker | `node bin/pdg.js scene <demo> <id> --narration "..."` (see `docs/spec-tools.md`) |
| Convert old `.ts` config files | `node bin/pdg.js config-migrate` |

## Files in `.build/<demo>/`
```
Replace with:
```markdown
| Change one scene marker | `node bin/pdg.js scene <demo> <id> --narration "..."` (see `docs/spec-tools.md`) |
| Convert old `.ts` config files | `node bin/pdg.js config-migrate` |
| Local web interface | `node bin/pdg.js ui`, open `http://127.0.0.1:4321/` (see `docs/ui.md`) |

## Files in `.build/<demo>/`
```

**Verify:** `grep -c "^| \`" docs/ui.md` prints `24`. `npm run check` shows no failed test and ends with `Tests  618 passed (618)`.

---

## Review gate (human)

1. Start `node bin/pdg.js ui` in your repository and open `http://127.0.0.1:4321/`: the placeholder page shows.
2. Run a real job through the API on one of your demos and watch the output arrive: `curl -s -X POST -H "content-type: application/json" -d '{"command":"run","options":{"demo":"<demo>","draft":true}}' http://127.0.0.1:4321/api/jobs`, then `curl -sN http://127.0.0.1:4321/api/jobs/<id>/events`.
3. Start a long job (for example `author` with `headed: true`) and cancel it with `curl -s -X POST -H "content-type: application/json" -d "{}" http://127.0.0.1:4321/api/jobs/<id>/cancel`: the browser window closes and the job ends as `cancelled`.
4. Edit a spec in your editor while `curl -sN http://127.0.0.1:4321/api/watch` runs: one `change` event per save.
5. Read `docs/ui.md`: it is the contract UI-3 is built on, so say now if an endpoint is missing or shaped wrong.
6. When this is accepted, UI-3 (the Preact and Zustand frontend built with Vite) is planned next.
