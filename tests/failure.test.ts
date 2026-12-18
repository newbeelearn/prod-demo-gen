import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  formatFailure,
  parseErrorMessage,
  readFailure,
  redactText,
  sanitizeUrl,
  specLineOf,
  stripAnsi,
  type FailureInfo,
} from '../src/runtime/failure';
import { playwrightFailure } from '../src/runner';
import { failureOf } from '../ui/src/lib/failure';

const CLICK_TIMEOUT = [
  '\u001b[31mError: locator.click: Timeout 2000ms exceeded.\u001b[39m',
  'Call log:',
  "  - waiting for getByRole('button', { name: 'Apply' })",
  '    - locator resolved to <button id="apply">Apply</button>',
  '  - attempting click action',
  '    - element is visible, enabled and stable',
  '    - <div class="overlay"></div> intercepts pointer events',
  '  - retrying click action',
  '    - <div class="overlay"></div> intercepts pointer events',
  '    - <span class="toast">Saved</span> from <div id="toasts">…</div> subtree intercepts pointer events',
].join('\n');

const info = (over: Partial<FailureInfo> = {}): FailureInfo => ({
  version: 1,
  mode: 'record',
  scene: 'dates',
  line: 14,
  statement: "await page.getByRole('button', { name: 'Apply' }).click();",
  reason: 'locator.click: Timeout 2000ms exceeded.',
  locator: "getByRole('button', { name: 'Apply' })",
  blockedBy: ['<div class="overlay"></div>'],
  url: 'http://localhost:3000/report',
  title: 'Report',
  screenshot: 'diagnostics/failure.png',
  snapshot: 'diagnostics/failure.txt',
  ...over,
});

describe('parseErrorMessage', () => {
  it('reads the reason, the locator and the elements that covered it', () => {
    expect(parseErrorMessage(CLICK_TIMEOUT)).toEqual({
      reason: 'locator.click: Timeout 2000ms exceeded.',
      locator: "getByRole('button', { name: 'Apply' })",
      blockedBy: ['<div class="overlay"></div>', '<span class="toast">Saved</span>'],
    });
  });

  it('reads the locator of a failed expect', () => {
    const message = "Error: expect(locator).toHaveText(expected) failed\n\nLocator:  locator('#count')\nExpected: \"Count: 2\"";
    expect(parseErrorMessage(message)).toMatchObject({
      reason: 'expect(locator).toHaveText(expected) failed',
      locator: "locator('#count')",
      blockedBy: [],
    });
  });

  it('has a reason for an empty message', () => {
    expect(parseErrorMessage('').reason).toBe('the test failed');
  });
});

describe('specLineOf', () => {
  it('finds the line of the spec in the stack', () => {
    const stack = [
      'Error: locator.click: Timeout',
      '    at Object.click (/repo/node_modules/playwright/lib/x.js:10:5)',
      '    at /repo/demos/a/a.spec.ts:14:61',
    ].join('\n');
    expect(specLineOf(stack, '/repo/demos/a/a.spec.ts')).toBe(14);
    expect(specLineOf(stack, '/repo/demos/b/b.spec.ts')).toBeNull();
  });
});

describe('redaction', () => {
  it('drops credentials, query and fragment of web addresses', () => {
    expect(sanitizeUrl('https://user:pw@example.com/a?token=1#x')).toBe('https://example.com/a');
    expect(sanitizeUrl('file:///tmp/page.html?x=1')).toBe('file:///tmp/page.html?x=1');
    expect(sanitizeUrl('not a url')).toBe('not a url');
  });

  it('removes addresses with tokens and password values from text', () => {
    expect(redactText('go to https://a.test/cb?code=9 now, pw hunter2', ['hunter2'])).toBe('go to https://a.test/cb now, pw ••••');
  });

  it('strips terminal colours', () => {
    expect(stripAnsi('\u001b[31mred\u001b[39m')).toBe('red');
  });
});

describe('formatFailure', () => {
  it('names the scene, the statement, the reason, the blockers and the files', () => {
    expect(formatFailure(info(), '.build/a')).toEqual([
      "  in scene \"dates\", line 14: await page.getByRole('button', { name: 'Apply' }).click();",
      '  error: locator.click: Timeout 2000ms exceeded.',
      "  waiting for: getByRole('button', { name: 'Apply' })",
      '  covered by: <div class="overlay"></div>',
      '  see: .build/a/diagnostics/failure.png, .build/a/diagnostics/failure.txt',
    ]);
  });

  it('says when the test failed before the first scene', () => {
    const lines = formatFailure(info({ scene: null, line: null, statement: null, locator: null, blockedBy: [], screenshot: null, snapshot: null }), '.build/a');
    expect(lines).toEqual(['  before the first scene', '  error: locator.click: Timeout 2000ms exceeded.']);
  });
});

describe('playwrightFailure', () => {
  it('adds the saved report to the message and keeps it as diagnostics', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-failure-'));
    const outDir = path.join(root, '.build', 'a');
    fs.mkdirSync(path.join(outDir, 'diagnostics'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'diagnostics', 'failure.json'), JSON.stringify(info()));
    const error = playwrightFailure(1, 'no timeline written', path.join(outDir, 'run.json'), root);
    expect(error.message.split('\n')[0]).toBe('playwright exited with status 1; no timeline written');
    expect(error.message).toContain('in scene "dates", line 14');
    expect(error.message).toContain('see: .build/a/diagnostics/failure.png');
    expect(error.diagnostics).toEqual(info());
    expect(readFailure(outDir)).toEqual(info());
  });

  it('is the plain message without a report', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-failure-'));
    const error = playwrightFailure(2, 'narration.json not written', path.join(root, 'run.json'), root);
    expect(error.message).toBe('playwright exited with status 2; narration.json not written');
    expect(error.diagnostics).toBeNull();
  });
});

describe('failureOf (interface)', () => {
  const job = (state: string, result: unknown) => ({ state, result });

  it('reads the failure report of a failed job', () => {
    expect(failureOf(job('failed', { diagnostics: info() }))?.scene).toBe('dates');
  });

  it('is null for other jobs and results', () => {
    expect(failureOf(job('done', { diagnostics: info() }))).toBeNull();
    expect(failureOf(job('failed', null))).toBeNull();
    expect(failureOf(job('failed', { diagnostics: { scene: 'a' } }))).toBeNull();
  });
});
