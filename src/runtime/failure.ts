// When the test of a demo fails while pdg collects, observes or records it, the fixture saves what the page
// looked like: a screenshot, the visible text and the accessibility snapshot, and failure.json with the scene,
// the statement and the reason. The stage that started Playwright reads failure.json and puts it into its error.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { VISIBLE_TEXT_SCRIPT, rowsFromBoxes, type TextBox } from './observe-text';

export const DIAGNOSTICS_DIR = 'diagnostics';
export const FAILURE_JSON = 'failure.json';
export const FAILURE_PNG = 'failure.png';
export const FAILURE_TXT = 'failure.txt';

const CAPTURE_TIMEOUT_MS = 5000;
const MAX_BLOCKERS = 3;
const MAX_FIELD = 300;

export interface FailureInfo {
  version: 1;
  mode: string;
  // the last scene that started; null when the test failed before the first demo.scene()
  scene: string | null;
  // the line of the spec where the failing statement is, and that line
  line: number | null;
  statement: string | null;
  // the first line of the error, the locator Playwright waited for, and what covered the element
  reason: string;
  locator: string | null;
  blockedBy: string[];
  url: string | null;
  title: string | null;
  // paths relative to the build directory of the demo
  screenshot: string | null;
  snapshot: string | null;
}

export interface FailureInput {
  mode: string;
  outDir: string;
  scene: string | null;
  specFile: string;
  error: { message?: string; stack?: string } | undefined;
}

export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

function clip(text: string): string {
  return text.length > MAX_FIELD ? `${text.slice(0, MAX_FIELD - 1)}…` : text;
}

export function parseErrorMessage(message: string): { reason: string; locator: string | null; blockedBy: string[] } {
  const lines = stripAnsi(message)
    .split('\n')
    .map((l) => l.trimEnd());
  const reason = clip((lines.find((l) => l.trim() !== '') ?? 'the test failed').trim().replace(/^Error:\s*/, ''));
  let locator: string | null = null;
  for (const l of lines) {
    const m = /waiting for (.+)$/.exec(l) ?? /^\s*Locator:\s*(.+)$/.exec(l);
    if (m !== null) {
      locator = clip(m[1].trim());
      break;
    }
  }
  const blockedBy: string[] = [];
  for (const l of lines) {
    const m = /^\s*-\s*(.+?)\s+(?:from\s+.+?\s+subtree\s+)?intercepts pointer events/.exec(l);
    if (m === null) continue;
    const element = clip(m[1].trim());
    if (!blockedBy.includes(element)) blockedBy.push(element);
    if (blockedBy.length === MAX_BLOCKERS) break;
  }
  return { reason, locator, blockedBy };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The line of the spec in the stack of the error (the first frame that is in the spec file).
export function specLineOf(stack: string, specFile: string): number | null {
  const m = new RegExp(`${escapeRegExp(specFile)}:(\\d+):\\d+`).exec(stripAnsi(stack));
  return m === null ? null : Number(m[1]);
}

// Credentials, the query and the fragment of web addresses can hold tokens; they are left out.
export function sanitizeUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return url;
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

export function redactText(text: string, secrets: string[]): string {
  let out = text.replace(/https?:\/\/[^\s"'<>)]+/g, (m) => sanitizeUrl(m));
  for (const secret of secrets) {
    if (secret.length > 0) out = out.split(secret).join('••••');
  }
  return out;
}

async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${CAPTURE_TIMEOUT_MS} ms`)), CAPTURE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Never throws: every part that cannot be captured (a closed page, say) is left out.
export async function captureFailure(page: Page, input: FailureInput): Promise<FailureInfo> {
  const dir = path.join(input.outDir, DIAGNOSTICS_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const parsed = parseErrorMessage(input.error?.message ?? '');
  const line = specLineOf(input.error?.stack ?? input.error?.message ?? '', input.specFile);
  let statement: string | null = null;
  if (line !== null) {
    try {
      statement = clip(fs.readFileSync(input.specFile, 'utf8').split('\n')[line - 1]?.trim() ?? '') || null;
    } catch {
      statement = null;
    }
  }

  const info: FailureInfo = {
    version: 1,
    mode: input.mode,
    scene: input.scene,
    line,
    statement,
    ...parsed,
    url: null,
    title: null,
    screenshot: null,
    snapshot: null,
  };

  let secrets: string[] = [];
  try {
    info.url = sanitizeUrl(page.url());
    info.title = clip(await withTimeout(page.title()));
    secrets = await withTimeout(
      page.$$eval('input[type=password]', (els) => els.map((el) => (el as HTMLInputElement).value).filter((v) => v !== '')),
    );
  } catch {
    // the page is gone; keep what we have
  }

  try {
    fs.writeFileSync(path.join(dir, FAILURE_PNG), await page.screenshot({ type: 'png', timeout: CAPTURE_TIMEOUT_MS }));
    info.screenshot = `${DIAGNOSTICS_DIR}/${FAILURE_PNG}`;
  } catch {
    info.screenshot = null;
  }

  const parts: string[] = [`URL: ${info.url ?? '(unknown)'}`, `Title: ${info.title ?? '(unknown)'}`];
  try {
    const boxes = (await withTimeout(page.evaluate(VISIBLE_TEXT_SCRIPT))) as TextBox[];
    parts.push('', '--- visible text ---', rowsFromBoxes(boxes));
  } catch {
    // no text
  }
  try {
    const aria = await page.locator('body').ariaSnapshot({ timeout: CAPTURE_TIMEOUT_MS });
    parts.push('', '--- accessibility ---', aria);
  } catch {
    // no snapshot
  }
  if (parts.length > 2) {
    fs.writeFileSync(path.join(dir, FAILURE_TXT), redactText(parts.join('\n'), secrets) + '\n');
    info.snapshot = `${DIAGNOSTICS_DIR}/${FAILURE_TXT}`;
  }

  fs.writeFileSync(path.join(dir, FAILURE_JSON), JSON.stringify(info, null, 2) + '\n');
  return info;
}

export function readFailure(outDir: string): FailureInfo | null {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(outDir, DIAGNOSTICS_DIR, FAILURE_JSON), 'utf8')) as FailureInfo;
    return info.version === 1 ? info : null;
  } catch {
    return null;
  }
}

export function formatFailure(info: FailureInfo, buildDirShown: string): string[] {
  const where = info.scene === null ? 'before the first scene' : `in scene "${info.scene}"`;
  const lines = [
    info.line === null ? `  ${where}` : `  ${where}, line ${info.line}: ${info.statement ?? ''}`.trimEnd(),
    `  error: ${info.reason}`,
  ];
  if (info.locator !== null && !info.reason.includes(info.locator)) lines.push(`  waiting for: ${info.locator}`);
  for (const b of info.blockedBy) lines.push(`  covered by: ${b}`);
  const files = [info.screenshot, info.snapshot].filter((f): f is string => f !== null);
  if (files.length > 0) lines.push(`  see: ${files.map((f) => path.join(buildDirShown, f)).join(', ')}`);
  return lines;
}
