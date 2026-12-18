import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { classifyError, ERROR_CODES } from '../src/error-codes';
import { LlmAnswerError } from '../src/ai/llm';
import { PlaywrightFailure } from '../src/runner';

const pdg = (args: string[]) => spawnSync('node', [path.join(process.cwd(), 'bin', 'pdg.js'), ...args], { encoding: 'utf8' });

describe('error codes', () => {
  it('classifies the failures an agent acts on', () => {
    const c = (e: Error) => classifyError(e);
    expect(c(new Error('/x/.build/a/video.webm not found; run "pdg record a" first'))).toEqual({ code: 'missing-input', next: 'pdg record a' });
    expect(c(new PlaywrightFailure('playwright exited with status 1; no timeline written', null))).toEqual({ code: 'test-failed', next: null });
    expect(c(new Error('pdg.config.ts is no longer read; settings are JSON now. Convert it with: pdg config-migrate'))).toEqual({
      code: 'settings-invalid',
      next: 'pdg config-migrate',
    });
    expect(c(new Error('demos/a/demo.config.json: invalid settings (padMs: too small)')).code).toBe('settings-invalid');
    expect(c(new Error('TTS request to http://x/v1/audio/speech failed: fetch failed'))).toEqual({ code: 'speech-server', next: 'pdg tts-check' });
    expect(c(new Error('LLM request to http://x/v1/chat/completions failed: HTTP 500'))).toEqual({ code: 'model-server', next: 'pdg llm-check' });
    expect(c(new LlmAnswerError('the model did not give a valid answer', '')).code).toBe('model-answer');
    expect(c(new Error('spawnSync ffmpeg ENOENT'))).toEqual({ code: 'tool-missing', next: 'pdg doctor' });
    expect(c(Object.assign(new Error("error: unknown option '--x'"), { code: 'commander.unknownOption' })).code).toBe('usage');
    expect(c(new Error('something else'))).toEqual({ code: 'failed', next: null });
  });
});

describe('pdg capabilities and pdg doctor --json', () => {
  it('lists every command with its options, the stages and the error codes', () => {
    const r = pdg(['capabilities', '--json']);
    expect(r.status, r.stderr).toBe(0);
    const info = JSON.parse(r.stdout);
    expect(info.stages).toEqual(['collect', 'synthesize', 'record', 'captions', 'audio', 'render', 'outputs']);
    expect(Object.keys(info.errorCodes)).toEqual(Object.keys(ERROR_CODES));
    const run = info.commands.find((c: { name: string }) => c.name === 'run');
    expect(run.arguments).toEqual([{ name: 'demo', required: true, variadic: false }]);
    expect(run.options.map((o: { flags: string }) => o.flags)).toContain('--draft');
    expect(pdg(['capabilities']).stdout).toMatch(/^pdg 0\.1\.0\n {2}apply /);
  });

  it('prints the checks with stable ids', () => {
    const r = pdg(['doctor', '--json']);
    const out = JSON.parse(r.stdout);
    expect(out.checks.map((c: { id: string }) => c.id)).toEqual(['node', 'ffmpeg', 'ffprobe', 'libass', 'browser', 'tts']);
    expect(r.status).toBe(out.ok ? 0 : 1);
  });

  it('ships a skill that names only real commands and error codes', () => {
    const skill = fs.readFileSync(path.join(process.cwd(), '.claude', 'skills', 'pdg-demo', 'SKILL.md'), 'utf8');
    expect(skill).toMatch(/^---\nname: pdg-demo\ndescription: .+\n---\n/);
    const names = new Set(JSON.parse(pdg(['capabilities', '--json']).stdout).commands.map((c: { name: string }) => c.name));
    // the commands in code: fenced blocks and `inline code`
    const code = [...skill.matchAll(/```[a-z]*\n([\s\S]*?)```|`([^`\n]+)`/g)].map((m) => m[1] ?? m[2]).join('\n');
    const used = [...code.matchAll(/\bpdg(?:\.js)? ([a-z][a-z-]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(10);
    for (const cmd of used) expect(names.has(cmd), `pdg ${cmd}`).toBe(true);
    for (const code of Object.keys(ERROR_CODES)) expect(skill).toContain(`| \`${code}\` |`);
  });

  it('records the eval demos in CI with a command that exists', () => {
    const workflow = fs.readFileSync(path.join(process.cwd(), '.github', 'workflows', 'demo-evals.yml'), 'utf8');
    expect(workflow).toContain('node bin/pdg.js eval demos $DEMOS $DRAFT --report "$RUNNER_TEMP/report.md"');
    expect(workflow).toContain('node bin/pdg.js setup --with-deps');
    const evalCmd = JSON.parse(pdg(['capabilities', '--json']).stdout).commands.find((c: { name: string }) => c.name === 'eval');
    expect(evalCmd.subcommands.map((c: { name: string }) => c.name)).toEqual(['narration', 'demos']);
  });
});
