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
