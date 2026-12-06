# prd-demo-gen — P2-2 (phase 2, step 2: scene-level commands)

**Scope:** the commands the chat (P2-3) will call to change one scene, usable from the terminal and the UI today. Needs P2-1 and the `testTimeout: 30000` line in `vitest.config.ts`.

**What changes:**

1. `pdg author` with `--append`, `--after <scene>` or `--replace <scene>` first replays the spec up to that point in the new browser, then runs the goals from there. `--fresh` keeps the old behaviour (start from the URL). The first `page.goto` is not replayed, because the browser already opens the start URL.
2. `pdg author --replace <scene>` takes exactly one goal and re-records that scene in place: the marker, id, narration and caption stay, the statements are replaced, and the `ai` hint becomes the goal.
3. `pdg narrate --regenerate <ids> --instruction "<text>"` rewrites those scenes only, giving the model the instruction and the current narration.
4. `pdg narrate --regenerate <ids> --caption` writes a short on-screen caption into the marker's `caption` option; the narration and the audio stay as they are.
5. The UI job API accepts `fresh` for `author` and `instruction` and `caption` for `narrate`. The UI screens do not change; the chat uses these in P2-3.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks, including the one line in `src/cli.ts` that starts with a tab (`\trewrite: options.rewrite,`); it is in a Find block and must stay as it is.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. The test counts assume the end-to-end tests run, as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with UI-1 to UI-3, the `--narrate` fix, P2-1 and the test timeout applied, and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: the page can run spec statements

**Context:** Adds `run(code)` to the page the author uses: it runs Playwright statements of a spec in that page, with `page`, `expect` and a `demo` whose `scene`, `wait` and `end` do nothing, then waits for the page to settle. The fake pages of the tests get the method too; the one in `tests/author.test.ts` records the code it was given.
**Target Files:** `src/author/page.ts`, `src/author/browser.ts`, `tests/author-probe.test.ts`, `tests/author.test.ts`

**Change 1:** `src/author/page.ts`
Identifier: the block that starts near line 10 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  act(choice: ActionChoice): Promise<void>;
  settle(ms: number): Promise<void>;
  close(): Promise<void>;
}
```
Replace with:
```ts
  act(choice: ActionChoice): Promise<void>;
  settle(ms: number): Promise<void>;
  // runs statements of a spec (Playwright code using page, expect and demo) in this page
  run(code: string): Promise<void>;
  close(): Promise<void>;
}
```

**Change 2:** `src/author/browser.ts`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { chromium } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';
```
Replace with:
```ts
import { chromium, expect } from '@playwright/test';
import type { ActionChoice } from './statement';
import type { OpenPageOptions, ProbePage } from './page';
```

**Change 3:** `src/author/browser.ts`
Identifier: the block that starts near line 63 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    },
    settle,
    close: async (): Promise<void> => {
      await browser.close();
```
Replace with:
```ts
    },
    settle,
    run: async (code: string): Promise<void> => {
      const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (
        ...args: string[]
      ) => (...values: unknown[]) => Promise<void>;
      const demo = { scene: async (): Promise<void> => undefined, wait: async (): Promise<void> => undefined, end: async (): Promise<void> => undefined };
      await new AsyncFunction('page', 'expect', 'demo', code)(page, expect, demo);
      await settle(opts.settleMs);
    },
    close: async (): Promise<void> => {
      await browser.close();
```

**Change 4:** `tests/author-probe.test.ts`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
  closed = false;
  private index = 0;
```
Replace with:
```ts
class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
  ran: string[] = [];
  closed = false;
  private index = 0;
```

**Change 5:** `tests/author-probe.test.ts`
Identifier: the block that starts near line 58 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  }
  async settle(): Promise<void> {}
  async close(): Promise<void> {
    this.closed = true;
```
Replace with:
```ts
  }
  async settle(): Promise<void> {}
  async run(code: string): Promise<void> {
    this.ran.push(code);
  }
  async close(): Promise<void> {
    this.closed = true;
```

**Change 6:** `tests/author.test.ts`
Identifier: the first lines of `class FakePage`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
```
Replace with:
```ts
class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
  ran: string[] = [];
```

**Change 7:** `tests/author.test.ts`
Identifier: the `settle` and `close` methods of `class FakePage`
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  async settle(): Promise<void> {}
  async close(): Promise<void> {
```
Replace with:
```ts
  async settle(): Promise<void> {}
  async run(code: string): Promise<void> {
    this.ran.push(code);
  }
  async close(): Promise<void> {
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/author.test.ts tests/author-probe.test.ts` ends with `Tests  29 passed (29)`.

---

## Prompt 2: which statements bring the browser to a scene

**Context:** `replayPlan(source, label, mode)` returns the code to replay for a stitch mode (up to the marker for replace, to the end of the scene for after, to `demo.end()` for append), without a first `page.goto`, with TypeScript types taken out where Node can do it (22.13 or newer), and how many statements that is.
**Target Files:** `src/author/replay.ts` (new), `tests/author-replay.test.ts` (new)

**Change 1:** `src/author/replay.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as nodeModule from 'node:module';
import { outlineSource } from '../ast/outline';
import { parseSpec } from '../ast/source';
import type { StitchMode } from '../ast/stitch';

export interface ReplayPlan {
  code: string;
  statements: number;
  point: string;
}

const isEnd = (text: string): boolean => /^await demo\.end\(/.test(text);
const isGoto = (text: string): boolean => /^await page\.goto\(/.test(text);

// Node 22.13+ can strip TypeScript types without a compiler; older versions get the code as it is.
function stripTypes(code: string): string {
  const strip = (nodeModule as { stripTypeScriptTypes?: (code: string) => string }).stripTypeScriptTypes;
  if (typeof strip !== 'function') return code;
  const emit = process.emitWarning;
  process.emitWarning = (() => undefined) as typeof process.emitWarning;
  try {
    return strip(code);
  } finally {
    process.emitWarning = emit;
  }
}

// The statements of the spec that bring the browser to the point where the new steps of a stitch mode go:
// the start of the scene for replace, the end of the scene for after, the end of the demo for append.
// A first "await page.goto(...)" is left out, because the author opens the start URL itself.
export function replayPlan(source: string, label: string, mode: StitchMode): ReplayPlan {
  const spec = parseSpec(source, label);
  const items = outlineSource(source, label).items;
  let stop: number;
  let point: string;
  if (mode.kind === 'append') {
    stop = items.findIndex((item) => item.kind === 'statement' && isEnd(item.text));
    if (stop < 0) stop = items.length;
    point = 'the end of the demo';
  } else {
    const marker = items.findIndex((item) => item.markerId === mode.scene);
    if (marker < 0) {
      const ids = items.map((item) => item.markerId).filter((id): id is string => id !== null);
      throw new Error(`scene "${mode.scene}" not found (scenes: ${ids.join(', ') || 'none'})`);
    }
    if (mode.kind === 'replace') {
      stop = marker;
      point = `the start of scene "${mode.scene}"`;
    } else {
      stop = items.findIndex((item, i) => i > marker && (item.kind === 'marker' || isEnd(item.text)));
      if (stop < 0) stop = items.length;
      point = `the end of scene "${mode.scene}"`;
    }
  }
  const start = items.length > 0 && isGoto(items[0].text) ? 1 : 0;
  const code = spec.statements
    .slice(start, Math.max(start, stop))
    .map((s) => source.slice(s.start, s.end))
    .join('\n');
  return { code: stripTypes(code), statements: Math.max(0, stop - start), point };
}
```

**Change 2:** `tests/author-replay.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { replayPlan } from '../src/author/replay';

const SPEC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('t', async ({ page, demo }) => {",
  '  await page.goto("http://app.test/");',
  "  await demo.scene('open', 'We open it.');",
  "  await page.getByRole('button', { name: 'Open' }).click();",
  "  await demo.scene('filter', 'We filter.');",
  "  const box = page.getByRole('textbox') as any;",
  "  await box.fill('tool');",
  "  await demo.scene('wrap-up');",
  '  await demo.end();',
  '});',
  '',
].join('\n');

describe('replayPlan', () => {
  it('replays up to the start of the scene for replace, without the first page.goto', () => {
    const plan = replayPlan(SPEC, 'demo.spec.ts', { kind: 'replace', scene: 'filter' });
    expect(plan.point).toBe('the start of scene "filter"');
    expect(plan.statements).toBe(2);
    expect(plan.code).toBe("await demo.scene('open', 'We open it.');\nawait page.getByRole('button', { name: 'Open' }).click();");
  });

  it('replays to the end of the scene for after, with the TypeScript types taken out', () => {
    const plan = replayPlan(SPEC, 'demo.spec.ts', { kind: 'after', scene: 'filter' });
    expect(plan.point).toBe('the end of scene "filter"');
    expect(plan.statements).toBe(5);
    expect(plan.code).not.toContain(' as any');
    expect(plan.code).toContain("await box.fill('tool');");
  });

  it('replays everything before demo.end() for append', () => {
    const plan = replayPlan(SPEC, 'demo.spec.ts', { kind: 'append' });
    expect(plan.point).toBe('the end of the demo');
    expect(plan.statements).toBe(6);
    expect(plan.code).toContain("await demo.scene('wrap-up');");
    expect(plan.code).not.toContain('demo.end');
  });

  it('names the scenes when the scene does not exist', () => {
    expect(() => replayPlan(SPEC, 'demo.spec.ts', { kind: 'replace', scene: 'nope' })).toThrow(
      'scene "nope" not found (scenes: open, filter, wrap-up)',
    );
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/author-replay.test.ts` ends with `Tests  4 passed (4)`.

---

## Prompt 3: pdg author replays the spec; --replace re-records one scene; --fresh

**Context:** `authorDemo` replays the spec before the first goal when a mode is given (not with `fresh`, not for a demo it just created). A failed replay closes the browser, changes nothing and says what failed. `--replace` takes exactly one goal (checked before the browser opens), writes no new marker for it, and sets the goal as the `ai` hint of the scene after the stitch. The result has `replayed` (number of statements) and the output says it.
**Target Files:** `src/stages/author.ts`, `src/cli.ts`, `tests/author.test.ts`

**Change 1:** `src/stages/author.ts`
Identifier: the block that starts near line 4 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { markerStatement } from '../ast/edits';
import { outlineSpec } from '../ast/outline';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { runGoal, shortMessage, type GoalRun, type VisionMode } from '../author/run';
import { loadConfig } from '../config-loader';
```
Replace with:
```ts
import { markerStatement } from '../ast/edits';
import { outlineSpec } from '../ast/outline';
import { updateScene } from '../ast/scene-edit';
import type { OpenPageOptions, ProbePage } from '../author/page';
import { replayPlan, type ReplayPlan } from '../author/replay';
import { runGoal, shortMessage, type GoalRun, type VisionMode } from '../author/run';
import { loadConfig } from '../config-loader';
```

**Change 2:** `src/stages/author.ts`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  vision?: VisionMode;
  mode?: StitchOptions['mode'];
  dryRun?: boolean;
  interactive?: boolean;
```
Replace with:
```ts
  vision?: VisionMode;
  mode?: StitchOptions['mode'];
  fresh?: boolean;
  dryRun?: boolean;
  interactive?: boolean;
```

**Change 3:** `src/stages/author.ts`
Identifier: the block that starts near line 47 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  goals: GoalSummary[];
  notRun: string[];
  recordedFile: string | null;
  detailsFile: string;
```
Replace with:
```ts
  goals: GoalSummary[];
  notRun: string[];
  replayed: number;
  recordedFile: string | null;
  detailsFile: string;
```

**Change 4:** `src/stages/author.ts`
Identifier: the block that starts near line 69 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

export function authorCodegenText(url: string, runs: { id: string; run: GoalRun }[]): string {
  const body: string[] = [];
  for (const { id, run } of runs) {
    body.push(`  ${markerStatement({ insertBefore: 0, id, ai: run.goal })}`);
    for (const statement of run.statements) body.push(`  ${statement}`);
    for (const statement of run.noEffect) body.push(`  // no visible effect, left out: ${statement}`);
```
Replace with:
```ts
}

export function authorCodegenText(url: string, runs: { id: string; run: GoalRun }[], markers = true): string {
  const body: string[] = [];
  for (const { id, run } of runs) {
    if (markers) body.push(`  ${markerStatement({ insertBefore: 0, id, ai: run.goal })}`);
    for (const statement of run.statements) body.push(`  ${statement}`);
    for (const statement of run.noEffect) body.push(`  // no visible effect, left out: ${statement}`);
```

**Change 5:** `src/stages/author.ts`
Identifier: the block that starts near line 90 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
export async function authorDemo(demo: string, opts: AuthorOptions): Promise<AuthorResult> {
  if (opts.goals.length === 0) throw new Error('give at least one goal (--goal "..." or --goals-file <file>)');
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
```
Replace with:
```ts
export async function authorDemo(demo: string, opts: AuthorOptions): Promise<AuthorResult> {
  if (opts.goals.length === 0) throw new Error('give at least one goal (--goal "..." or --goals-file <file>)');
  const replace = opts.mode?.kind === 'replace' ? opts.mode.scene : null;
  if (replace !== null && opts.goals.length !== 1) {
    throw new Error(`--replace ${replace} takes exactly one goal (given ${opts.goals.length})`);
  }
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
```

**Change 6:** `src/stages/author.ts`
Identifier: the block that starts near line 109 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const used = new Set(outlineSpec(spec).items.map((item) => item.markerId).filter((id): id is string => id !== null));
  const dir = buildDir(demo, root);
```
Replace with:
```ts
  if (config.ai.description) product.push(`About: ${config.ai.description}`);

  const replay: ReplayPlan | null =
    opts.mode !== undefined && opts.fresh !== true && !created
      ? replayPlan(fs.readFileSync(spec, 'utf8'), spec, opts.mode)
      : null;

  const used = new Set(outlineSpec(spec).items.map((item) => item.markerId).filter((id): id is string => id !== null));
  const dir = buildDir(demo, root);
```

**Change 7:** `src/stages/author.ts`
Identifier: the block that starts near line 122 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    imageQuality: author.imageQuality,
  });

  const client = opts.client ?? new OpenAiChatClient(settings);
```
Replace with:
```ts
    imageQuality: author.imageQuality,
  });

  if (replay !== null && replay.statements > 0) {
    try {
      await page.run(replay.code);
    } catch (e) {
      await page.close();
      throw new Error(
        `could not bring the browser to ${replay.point}: ${shortMessage(e)}\n` +
          'the spec statements before that point are replayed in a fresh browser; statements that use variables from outside the test cannot run there. Give --fresh to start from the URL instead.',
      );
    }
  }

  const client = opts.client ?? new OpenAiChatClient(settings);
```

**Change 8:** `src/stages/author.ts`
Identifier: the block that starts near line 185 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  if (total > 0) {
    recordedFile = recordedFileOf(demo, root);
    fs.writeFileSync(recordedFile, authorCodegenText(url, runs));
    stitched = await stitchDemo(demo, {
      root,
```
Replace with:
```ts
  if (total > 0) {
    recordedFile = recordedFileOf(demo, root);
    fs.writeFileSync(recordedFile, authorCodegenText(url, runs, replace === null));
    stitched = await stitchDemo(demo, {
      root,
```

**Change 9:** `src/stages/author.ts`
Identifier: the block that starts near line 194 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      choose: opts.choose,
    });
  }
  return { demo, created, url, goals, notRun, recordedFile, detailsFile, stitched };
}

```
Replace with:
```ts
      choose: opts.choose,
    });
    if (replace !== null && !stitched.dryRun && !stitched.cancelled) updateScene(spec, replace, { ai: runs[0].run.goal });
  }
  return { demo, created, url, goals, notRun, replayed: replay?.statements ?? 0, recordedFile, detailsFile, stitched };
}

```

**Change 10:** `src/stages/author.ts`
Identifier: the block that starts near line 201 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  const lines: string[] = [];
  if (result.created) lines.push(`created demos/${result.demo}/ (bare spec)`);
  result.goals.forEach((g, i) => {
    const ok = g.stopped === 'done';
```
Replace with:
```ts
  const lines: string[] = [];
  if (result.created) lines.push(`created demos/${result.demo}/ (bare spec)`);
  if (result.replayed > 0) {
    lines.push(`replayed ${result.replayed} spec statement${result.replayed === 1 ? '' : 's'} before the first goal`);
  }
  result.goals.forEach((g, i) => {
    const ok = g.stopped === 'done';
```

**Change 11:** `src/cli.ts`
Identifier: the options of the `author` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  .option('--replace <scene>', 'replace the statements of that scene')
  .option('--dry-run', 'record the steps but do not change the spec')
  .option('--narrate', 'run pdg narrate afterwards (writes narrations for the new scenes)')
```
Replace with:
```ts
  .option('--replace <scene>', 'replace the statements of that scene (takes exactly one goal; the goal becomes the scene\'s ai hint)')
  .option('--fresh', 'start from the URL; without it --append, --after and --replace first replay the spec up to that point')
  .option('--dry-run', 'record the steps but do not change the spec')
  .option('--narrate', 'run pdg narrate afterwards (writes narrations for the new scenes)')
```

**Change 12:** `src/cli.ts`
Identifier: the option types of the `author` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        replace?: string;
        dryRun?: boolean;
        narrate?: boolean;
      },
```
Replace with:
```ts
        replace?: string;
        fresh?: boolean;
        dryRun?: boolean;
        narrate?: boolean;
      },
```

**Change 13:** `src/cli.ts`
Identifier: the call of `authorDemo` in the `author` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        mode: stitchModeFromFlags(options),
        dryRun: options.dryRun,
      });
      setResult({ author: result, narrate: null });
```
Replace with:
```ts
        mode: stitchModeFromFlags(options),
        fresh: options.fresh,
        dryRun: options.dryRun,
      });
      setResult({ author: result, narrate: null });
```

**Change 14:** `tests/author.test.ts`
Identifier: the `readGoals` tests at the end of the file; the new tests go after them
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
describe('readGoals', () => {
  it('reads one goal per line and ignores empty lines and comments', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-goals-')), 'goals.txt');
    fs.writeFileSync(file, '# the tour\nopen the date menu\n\n  filter the pages by the word tool  \r\n# last\n');
    expect(readGoals(file)).toEqual(['open the date menu', 'filter the pages by the word tool']);
  });
});
```
Replace with:
```ts
describe('readGoals', () => {
  it('reads one goal per line and ignores empty lines and comments', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-goals-')), 'goals.txt');
    fs.writeFileSync(file, '# the tour\nopen the date menu\n\n  filter the pages by the word tool  \r\n# last\n');
    expect(readGoals(file)).toEqual(['open the date menu', 'filter the pages by the word tool']);
  });
});

describe('authorDemo in place', () => {
  const EXISTING = [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    "test('t', async ({ page, demo }) => {",
    '  await page.goto("http://app.test/");',
    "  await demo.scene('open', 'We open it.');",
    "  await page.getByRole('button', { name: 'Open' }).click();",
    "  await demo.scene('dates', 'We pick a date.', { ai: 'old goal' });",
    "  await page.getByRole('button', { name: 'Old' }).click();",
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
  const OPEN = "await page.getByRole('button', { name: 'Open' }).click();";

  it('--replace replays the spec to the start of the scene, keeps its marker and narration and sets the goal as its ai hint', async () => {
    const root = makeRoot(EXISTING);
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'replace', scene: 'dates' }, ...base(page, client) });
    expect(page.ran).toEqual([`await demo.scene('open', 'We open it.');\n${OPEN}`]);
    expect(result.replayed).toBe(2);
    const spec = specOf(root);
    expect(spec).toContain("  await demo.scene('dates', 'We pick a date.', { ai: 'open the date menu' });");
    expect(spec).toContain("  await page.getByRole('button', { name: 'Last 30 Days' }).click();");
    expect(spec).not.toContain("name: 'Old'");
    expect(spec.match(/demo\.scene\(/g)).toHaveLength(2);
    expect(formatAuthor(result)).toContain('replayed 2 spec statements before the first goal');
  });

  it('--replace takes exactly one goal and the browser is not opened otherwise', async () => {
    const root = makeRoot(EXISTING);
    let opened = false;
    const page = new FakePage([S0]);
    await expect(
      authorDemo('demo-a', {
        root,
        goals: [GOAL1, GOAL2],
        mode: { kind: 'replace', scene: 'dates' },
        ...base(page, new ScriptedClient([])),
        openPage: async () => {
          opened = true;
          return page;
        },
      }),
    ).rejects.toThrow('--replace dates takes exactly one goal (given 2)');
    expect(opened).toBe(false);
  });

  it('--after replays to the end of the scene; --fresh starts from the URL', async () => {
    const root = makeRoot(EXISTING);
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    await authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'after', scene: 'open' }, dryRun: true, ...base(page, client) });
    expect(page.ran).toEqual([`await demo.scene('open', 'We open it.');\n${OPEN}`]);

    const fresh = new FakePage([S0, S1]);
    const client2 = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'append' }, fresh: true, dryRun: true, ...base(fresh, client2) });
    expect(fresh.ran).toEqual([]);
    expect(result.replayed).toBe(0);
  });

  it('a replay that fails closes the browser, leaves the spec as it is and suggests --fresh', async () => {
    const root = makeRoot(EXISTING);
    const page = new FakePage([S0]);
    page.run = async (): Promise<void> => {
      throw new ReferenceError('pageUrl is not defined');
    };
    await expect(
      authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'append' }, ...base(page, new ScriptedClient([])) }),
    ).rejects.toThrow('could not bring the browser to the end of the demo: pageUrl is not defined');
    expect(page.closed).toBe(true);
    expect(specOf(root)).toBe(EXISTING);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/author.test.ts tests/author-replay.test.ts` ends with `Tests  19 passed (19)`. `node bin/pdg.js author --help | grep -c "fresh"` prints `1`.

---

## Prompt 4: pdg narrate --instruction and --caption

**Context:** `steerBrief` adds the instruction and the current narration to the extra instructions of the brief, and for a caption the caption style and length (at least 10, at most `captions.maxCharsPerLine` x `captions.maxLines` characters). With either option only the scenes in `--regenerate` are written; a caption goes into the `caption` option through `updateScene`. The result has `caption`, and the summary line says "caption" instead of "narration". The history line records `target` and `instruction`.
**Target Files:** `src/stages/narrate.ts`, `src/cli.ts`, `tests/narrate.test.ts`

**Change 1:** `src/stages/narrate.ts`
Identifier: the block that starts near line 2 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LEVELS, assembleBrief, configWarnings, type Level } from '../ai/brief';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { generateNarration, observeFacts } from '../ai/narration';
```
Replace with:
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LEVELS, assembleBrief, configWarnings, type Brief, type Level } from '../ai/brief';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { generateNarration, observeFacts } from '../ai/narration';
```

**Change 2:** `src/stages/narrate.ts`
Identifier: the block that starts near line 8 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { loadDemoEvidence } from '../ai/scenes';
import { setNarrations } from '../ast/narration-edit';
import { loadConfig } from '../config-loader';
import { buildDir, readJson } from '../io';
import { specFile } from '../project';
import { ObserveFileSchema, type Config } from '../schemas/index';
import { specHashOf } from '../spec-hash';
import { observeStage } from './observe';
```
Replace with:
```ts
import { loadDemoEvidence } from '../ai/scenes';
import { setNarrations } from '../ast/narration-edit';
import { updateScene } from '../ast/scene-edit';
import { loadConfig } from '../config-loader';
import { buildDir, readJson } from '../io';
import { specFile } from '../project';
import { ObserveFileSchema, type Config } from '../schemas/index';
import { DEFAULT_STYLES } from '../schemas/prompt-defaults';
import { specHashOf } from '../spec-hash';
import { observeStage } from './observe';
```

**Change 3:** `src/stages/narrate.ts`
Identifier: the block that starts near line 23 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  regenerate?: string[];
  rewrite?: boolean;
  thinking?: number;
  client?: LlmClient;
```
Replace with:
```ts
  regenerate?: string[];
  rewrite?: boolean;
  instruction?: string;
  caption?: boolean;
  thinking?: number;
  client?: LlmClient;
```

**Change 4:** `src/stages/narrate.ts`
Identifier: the block that starts near line 44 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
export interface NarrateResult {
  rows: NarrateRow[];
  observed: boolean;
  warnings: string[];
```
Replace with:
```ts
export interface NarrateResult {
  rows: NarrateRow[];
  caption: boolean;
  observed: boolean;
  warnings: string[];
```

**Change 5:** `src/stages/narrate.ts`
Identifier: the block that starts near line 59 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    extra: { ...extra, chat_template_kwargs: { ...kwargs, enable_thinking: true } },
  };
}

```
Replace with:
```ts
    extra: { ...extra, chat_template_kwargs: { ...kwargs, enable_thinking: true } },
  };
}

// The brief for one regenerated scene: the instruction and, for a caption, the caption style and length.
export function steerBrief(
  config: Config,
  brief: Brief,
  current: string | null,
  opts: { instruction?: string; caption?: boolean },
): Brief {
  const extra: string[] = [];
  const instructions = brief.ai?.instructions;
  if (instructions !== undefined) extra.push(instructions);
  if (opts.caption === true) {
    extra.push('Write the on-screen caption for this scene, not the spoken narration.');
    if (current !== null) extra.push(`The spoken narration is: "${current}".`);
  } else if (opts.instruction !== undefined && current !== null) {
    extra.push(`The current narration is: "${current}".`);
  }
  if (opts.instruction !== undefined) extra.push(opts.instruction.trim());
  const next: Brief = { ...brief, ai: { ...(brief.ai ?? {}), instructions: extra.join(' ') } };
  if (opts.caption === true) {
    const entry = config.ai.styles.caption;
    next.style = typeof entry === 'string' ? entry : entry !== undefined ? entry.text : DEFAULT_STYLES.caption;
    next.minChars = 10;
    next.maxChars = config.captions.maxCharsPerLine * config.captions.maxLines;
  }
  return next;
}

```

**Change 6:** `src/stages/narrate.ts`
Identifier: the block that starts near line 79 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const samples = opts.samples ?? 1;
  const dryRun = opts.dryRun === true || samples > 1;
```
Replace with:
```ts
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const dir = buildDir(demo, root);
  const caption = opts.caption === true;
  const steered = caption || opts.instruction !== undefined;
  if (steered && (opts.regenerate ?? []).length === 0) {
    throw new Error('--instruction and --caption need --regenerate <ids> (the scenes to write)');
  }
  if (opts.instruction !== undefined && opts.instruction.trim() === '') throw new Error('--instruction is empty');
  if (opts.instruction !== undefined && level === 'steps') {
    throw new Error('--instruction is not used at level steps; use --level hint or higher');
  }
  const samples = opts.samples ?? 1;
  const dryRun = opts.dryRun === true || samples > 1;
```

**Change 7:** `src/stages/narrate.ts`
Identifier: the block that starts near line 111 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  const rows: NarrateRow[] = [];
  const toWrite: { id: string; narration: string }[] = [];
  const previous: { id: string; narration: string }[] = [];

```
Replace with:
```ts
  const rows: NarrateRow[] = [];
  const toWrite: { id: string; narration: string }[] = [];
  const captions: { id: string; caption: string }[] = [];
  const previous: { id: string; narration: string }[] = [];

```

**Change 8:** `src/stages/narrate.ts`
Identifier: the block that starts near line 118 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const empty = existing === null || /^todo\b/i.test(existing);
    const forced = regenerate.has(scene.id);
    const rewrite = opts.rewrite === true && !empty;
    if (!forced && !rewrite && !(scene.ai !== null && empty)) {
      if (!empty && existing !== null) previous.push({ id: scene.id, narration: existing });
      rows.push({
        id: scene.id,
        status: 'skipped',
        reason: scene.ai === null ? 'no ai option' : 'already has narration',
        samples: [],
        attempts: 0,
```
Replace with:
```ts
    const empty = existing === null || /^todo\b/i.test(existing);
    const forced = regenerate.has(scene.id);
    const rewrite = opts.rewrite === true && !empty && !steered;
    if (!forced && (steered || (!rewrite && !(scene.ai !== null && empty)))) {
      if (!empty && existing !== null) previous.push({ id: scene.id, narration: existing });
      rows.push({
        id: scene.id,
        status: 'skipped',
        reason: steered ? 'not in --regenerate' : scene.ai === null ? 'no ai option' : 'already has narration',
        samples: [],
        attempts: 0,
```

**Change 9:** `src/stages/narrate.ts`
Identifier: the block that starts near line 132 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      continue;
    }
    const reason = forced ? 'regenerate' : rewrite ? 'rewrite' : 'no narration yet';

    try {
      const evidence =
        rewrite && scene.ai === null && existing !== null ? { ...scene, ai: { hint: existing } } : scene;
      const brief = assembleBrief(config, evidence, i, scenes.length, previous);
      if (level === 'images' && scene.images === null) throw new Error('no screenshots for this scene');
      if (level === 'facts') {
```
Replace with:
```ts
      continue;
    }
    const reason = caption ? 'caption' : forced ? 'regenerate' : rewrite ? 'rewrite' : 'no narration yet';

    try {
      const evidence =
        rewrite && scene.ai === null && existing !== null ? { ...scene, ai: { hint: existing } } : scene;
      const assembled = assembleBrief(config, evidence, i, scenes.length, previous);
      const brief = forced && steered ? steerBrief(config, assembled, empty ? null : existing, opts) : assembled;
      if (level === 'images' && scene.images === null) throw new Error('no screenshots for this scene');
      if (level === 'facts') {
```

**Change 10:** `src/stages/narrate.ts`
Identifier: the block that starts near line 174 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
            promptHash,
            narration: r.narration,
            attempts: r.attempts,
            soft: r.soft,
```
Replace with:
```ts
            promptHash,
            narration: r.narration,
            target: caption ? 'caption' : 'narration',
            instruction: opts.instruction ?? null,
            attempts: r.attempts,
            soft: r.soft,
```

**Change 11:** `src/stages/narrate.ts`
Identifier: the block that starts near line 182 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        );
      });
      previous.push({ id: scene.id, narration: first.narration });
      if (!dryRun) toWrite.push({ id: scene.id, narration: first.narration });
      rows.push({
        id: scene.id,
```
Replace with:
```ts
        );
      });
      if (caption) {
        if (!empty && existing !== null) previous.push({ id: scene.id, narration: existing });
        if (!dryRun) captions.push({ id: scene.id, caption: first.narration });
      } else {
        previous.push({ id: scene.id, narration: first.narration });
        if (!dryRun) toWrite.push({ id: scene.id, narration: first.narration });
      }
      rows.push({
        id: scene.id,
```

**Change 12:** `src/stages/narrate.ts`
Identifier: the block that starts near line 208 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts

  if (toWrite.length > 0) setNarrations(spec, toWrite);
  return { rows, observed, warnings: configWarnings(config) };
}

```
Replace with:
```ts

  if (toWrite.length > 0) setNarrations(spec, toWrite);
  for (const c of captions) updateScene(spec, c.id, { caption: c.caption });
  return { rows, caption, observed, warnings: configWarnings(config) };
}

```

**Change 13:** `src/stages/narrate.ts`
Identifier: the block that starts near line 238 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  const written = result.rows.filter((r) => r.status === 'written').length;
  if (written > 0) {
    lines.push('', `${written} narration${written === 1 ? '' : 's'} written into the spec; review with git diff.`);
  }
  return lines.join('\n');
```
Replace with:
```ts
  const written = result.rows.filter((r) => r.status === 'written').length;
  if (written > 0) {
    const what = result.caption ? 'caption' : 'narration';
    lines.push('', `${written} ${what}${written === 1 ? '' : 's'} written into the spec; review with git diff.`);
  }
  return lines.join('\n');
```

**Change 14:** `src/cli.ts`
Identifier: the options of the `narrate` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  .option('--rewrite', 'also rewrite scenes that already have a narration, using it as the hint')
  .option('--show-reasoning', 'print the reasoning of the model (only when it thinks)')
```
Replace with:
```ts
  .option('--rewrite', 'also rewrite scenes that already have a narration, using it as the hint')
  .option('--instruction <text>', 'with --regenerate: what to change, for example "shorter, mention the export button" (the current narration is given to the model)')
  .option('--caption', 'with --regenerate: write a short on-screen caption instead; the narration and the audio stay as they are')
  .option('--show-reasoning', 'print the reasoning of the model (only when it thinks)')
```

**Change 15:** `src/cli.ts`
Identifier: the option types of the `narrate` command
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        rewrite?: boolean;
        showReasoning?: boolean;
```
Replace with:
```ts
        rewrite?: boolean;
        instruction?: string;
        caption?: boolean;
        showReasoning?: boolean;
```

**Change 16:** `src/cli.ts`
Identifier: the call of `narrateDemo` in the `narrate` command (the first line starts with a tab)
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
	rewrite: options.rewrite,
        thinking: thinkingTokens,
```
Replace with:
```ts
	rewrite: options.rewrite,
        instruction: options.instruction,
        caption: options.caption,
        thinking: thinkingTokens,
```

**Change 17:** `tests/narrate.test.ts`
Identifier: the block that starts near line 195 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const text = formatNarrate({
      warnings: ['ai.title and ai.description are not set'],
      observed: true,
      rows: [
```
Replace with:
```ts
    const text = formatNarrate({
      warnings: ['ai.title and ai.description are not set'],
      caption: false,
      observed: true,
      rows: [
```

**Change 18:** `tests/narrate.test.ts`
Identifier: the block that starts near line 210 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect(text).toContain('1 narration written into the spec; review with git diff.');
  });
});
```
Replace with:
```ts
    expect(text).toContain('1 narration written into the spec; review with git diff.');
  });
});

describe('narrateDemo with an instruction or a caption', () => {
  const userTextOf = (client: FnClient): string =>
    client.requests[0].messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n');

  it('--instruction rewrites only the given scenes and gives the model the instruction and the current narration', async () => {
    const { root, spec } = makeRoot();
    const client = new FnClient(good);
    const result = await narrateDemo('demo-a', { root, config, regenerate: ['three'], instruction: 'Mention the receipt.', client });
    expect(result.rows.map((r) => [r.id, r.status])).toEqual([
      ['one', 'skipped'],
      ['two', 'skipped'],
      ['three', 'written'],
      ['four', 'skipped'],
    ]);
    expect(result.rows[0].reason).toBe('not in --regenerate');
    expect(client.requests).toHaveLength(1);
    expect(userTextOf(client)).toContain('Extra instructions: The current narration is: "Keep me.". Mention the receipt.');
    expect(specLine(spec, 'three')).toBe(
      "  await demo.scene('three', 'In part 1 we use the shop and watch it change.', { ai: 'Pay for the order' });",
    );
  });

  it('--caption writes the caption and leaves the narration as it is', async () => {
    const { root, spec } = makeRoot();
    const client = new FnClient(good);
    const result = await narrateDemo('demo-a', { root, config, regenerate: ['three'], caption: true, client });
    expect(result.caption).toBe(true);
    expect(result.rows[2]).toMatchObject({ status: 'written', reason: 'caption' });
    expect(userTextOf(client)).toContain('Write the on-screen caption for this scene, not the spoken narration. The spoken narration is: "Keep me.".');
    expect(userTextOf(client)).toContain('at most 12 words');
    expect(specLine(spec, 'three')).toBe(
      "  await demo.scene('three', 'Keep me.', { caption: 'In part 1 we use the shop and watch it change.', ai: 'Pay for the order' });",
    );
    expect(formatNarrate(result)).toContain('1 caption written into the spec');
  });

  it('--instruction and --caption need --regenerate, and --instruction needs a level above steps', async () => {
    const { root } = makeRoot();
    const client = new FnClient(good);
    await expect(narrateDemo('demo-a', { root, config, caption: true, client })).rejects.toThrow(
      '--instruction and --caption need --regenerate <ids>',
    );
    await expect(
      narrateDemo('demo-a', { root, config, regenerate: ['one'], instruction: 'Shorter.', level: 'steps', client }),
    ).rejects.toThrow('--instruction is not used at level steps');
    expect(client.requests).toHaveLength(0);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/narrate.test.ts` ends with `Tests  13 passed (13)`. `node bin/pdg.js narrate --help | grep -c "with --regenerate"` prints `2`.

---

## Prompt 5: the UI job API

**Context:** `author` accepts `fresh`, `narrate` accepts `instruction` (text) and `caption`. They become `--fresh`, `--instruction=<text>` and `--caption`.
**Target Files:** `src/ui/commands.ts`, `tests/ui-commands.test.ts`

**Change 1:** `src/ui/commands.ts`
Identifier: the block that starts near line 41 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      regenerate: z.array(Name).optional(),
      rewrite: z.boolean().optional(),
    })
    .strict(),
```
Replace with:
```ts
      regenerate: z.array(Name).optional(),
      rewrite: z.boolean().optional(),
      instruction: Text.optional(),
      caption: z.boolean().optional(),
    })
    .strict(),
```

**Change 2:** `src/ui/commands.ts`
Identifier: the block that starts near line 65 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      loadStorage: Text.optional(),
      placement: Placement.optional(),
      dryRun: z.boolean().optional(),
      narrate: z.boolean().optional(),
```
Replace with:
```ts
      loadStorage: Text.optional(),
      placement: Placement.optional(),
      fresh: z.boolean().optional(),
      dryRun: z.boolean().optional(),
      narrate: z.boolean().optional(),
```

**Change 3:** `src/ui/commands.ts`
Identifier: the block that starts near line 123 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      break;
    case 'narrate':
      argv = ['narrate', demo, ...value(o.level, '--level'), ...flag(o.dryRun, '--dry-run'), ...value(o.samples, '--samples'), ...(o.regenerate !== undefined && o.regenerate.length > 0 ? value(o.regenerate.join(','), '--regenerate') : []), ...flag(o.rewrite, '--rewrite')];
      break;
    case 'stitch':
```
Replace with:
```ts
      break;
    case 'narrate':
      argv = ['narrate', demo, ...value(o.level, '--level'), ...flag(o.dryRun, '--dry-run'), ...value(o.samples, '--samples'), ...(o.regenerate !== undefined && o.regenerate.length > 0 ? value(o.regenerate.join(','), '--regenerate') : []), ...flag(o.rewrite, '--rewrite'), ...value(o.instruction, '--instruction'), ...flag(o.caption, '--caption')];
      break;
    case 'stitch':
```

**Change 4:** `src/ui/commands.ts`
Identifier: the block that starts near line 132 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      break;
    case 'author':
      argv = ['author', demo, ...value(o.url, '--url'), ...(o.goals as string[]).flatMap((g) => value(g, '--goal')), ...value(o.steps, '--steps'), ...value(o.vision, '--vision'), ...flag(o.headed, '--headed'), ...value(o.loadStorage, '--load-storage'), ...placementFlags(o.placement), ...flag(o.dryRun, '--dry-run'), ...flag(o.narrate, '--narrate')];
      break;
  }
```
Replace with:
```ts
      break;
    case 'author':
      argv = ['author', demo, ...value(o.url, '--url'), ...(o.goals as string[]).flatMap((g) => value(g, '--goal')), ...value(o.steps, '--steps'), ...value(o.vision, '--vision'), ...flag(o.headed, '--headed'), ...value(o.loadStorage, '--load-storage'), ...placementFlags(o.placement), ...flag(o.fresh, '--fresh'), ...flag(o.dryRun, '--dry-run'), ...flag(o.narrate, '--narrate')];
      break;
  }
```

**Change 5:** `tests/ui-commands.test.ts`
Identifier: the block that starts near line 17 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    ]);
    expect(jobRequest('lint', { demo: 'd' })).toEqual({ command: 'lint', demo: 'd', argv: ['lint', 'd'] });
  });

```
Replace with:
```ts
    ]);
    expect(jobRequest('lint', { demo: 'd' })).toEqual({ command: 'lint', demo: 'd', argv: ['lint', 'd'] });
  });

  it('passes the scene-level options of author and narrate', () => {
    expect(
      jobRequest('author', { demo: 'd', goals: ['pick a date'], placement: { kind: 'replace', scene: 'dates' }, fresh: true }).argv,
    ).toEqual(['author', 'd', '--goal=pick a date', '--replace=dates', '--fresh']);
    expect(jobRequest('narrate', { demo: 'd', regenerate: ['a'], instruction: '-shorter', caption: true }).argv).toEqual([
      'narrate',
      'd',
      '--regenerate=a',
      '--instruction=-shorter',
      '--caption',
    ]);
  });

```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-commands.test.ts` ends with `Tests  5 passed (5)`.

---

## Prompt 6: documentation

**Context:** The new options in the AI guide, the quickstart and the UI API table.
**Target Files:** `docs/ai.md`, `docs/ai-quickstart.md`, `docs/ui.md`

**Change 1:** `docs/ai.md`
Identifier: the block that starts near line 136 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
````markdown
node bin/pdg.js narrate <demo> --regenerate a,b      # also (re)write these scenes
node bin/pdg.js narrate <demo> --level hint          # evidence level (default: ai.level)
```

````
Replace with:
````markdown
node bin/pdg.js narrate <demo> --regenerate a,b      # also (re)write these scenes
node bin/pdg.js narrate <demo> --level hint          # evidence level (default: ai.level)
node bin/pdg.js narrate <demo> --regenerate a --instruction "shorter, mention the export button"
node bin/pdg.js narrate <demo> --regenerate a --caption   # write the caption only
```

````

**Change 2:** `docs/ai.md`
Identifier: the block that starts near line 141 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

More options: `--rewrite` also rewrites scenes that already have a narration, using it as the hint (scenes with an `ai` option keep their hint), so short manual narrations can be upgraded without annotating every scene. `pdg run <demo> --narrate` runs `narrate` first and then the whole pipeline.

## pdg propose
```
Replace with:
```markdown

More options: `--rewrite` also rewrites scenes that already have a narration, using it as the hint (scenes with an `ai` option keep their hint), so short manual narrations can be upgraded without annotating every scene. `pdg run <demo> --narrate` runs `narrate` first and then the whole pipeline.

`--instruction <text>` (with `--regenerate`) says what to change. Only the scenes in `--regenerate` are written; the model gets the instruction and the current narration as extra instructions, after the scene's own `ai.instructions`. It needs a level above `steps`, because the prompt has no extra instructions at that level.

`--caption` (with `--regenerate`) writes a short on-screen caption into the marker's `caption` option instead of the narration, so the text on screen can differ from the audio. The narration, `tts` and the audio stay as they are. The caption uses the `caption` style (`ai.styles.caption`, or the built-in "One short sentence of at most 12 words ..."), at least 10 and at most `captions.maxCharsPerLine` x `captions.maxLines` characters (84 by default), and the model gets the spoken narration. `--instruction` can be added.

## pdg propose
```

**Change 3:** `docs/ai.md`
Identifier: the block that starts near line 163 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

The model operates the page for each goal (the same engine as `pdg author-probe`, see below), the goals run one after the other in one browser session, and every goal becomes a scene: `await demo.scene('<id>', null, { ai: '<the goal>' });` followed by the statements that had an effect. The recording is written to `.build/<demo>/codegen.ts` and stitched into the spec like `pdg codegen` does (a missing demo is created as a bare demo and needs `--url`; for a spec that already has statements give `--append`, `--after <scene>` or `--replace <scene>`, or the terminal asks; `--dry-run` records without changing the spec; the old spec is saved to `.build/<demo>/spec.before-stitch.ts`). The first goal that is not reached stops the run (the page is then in an unknown state); what it did before is kept, with a comment `// goal not reached (...)` in the recorded file. Steps that changed nothing are left out of the spec and shown as comments in the recorded file. The goals are the hints of the scenes, so `pdg narrate <demo>` (or `--narrate`) writes the narrations next. Details are in `.build/<demo>/author.json`. The model decides when a goal is done: say in the goal what the end state is (for example "from September 1 to September 30"), and look at the result before you make the video.

## pdg author-probe (experiment)
```
Replace with:
````markdown

The model operates the page for each goal (the same engine as `pdg author-probe`, see below), the goals run one after the other in one browser session, and every goal becomes a scene: `await demo.scene('<id>', null, { ai: '<the goal>' });` followed by the statements that had an effect. The recording is written to `.build/<demo>/codegen.ts` and stitched into the spec like `pdg codegen` does (a missing demo is created as a bare demo and needs `--url`; for a spec that already has statements give `--append`, `--after <scene>` or `--replace <scene>`, or the terminal asks; `--dry-run` records without changing the spec; the old spec is saved to `.build/<demo>/spec.before-stitch.ts`). The first goal that is not reached stops the run (the page is then in an unknown state); what it did before is kept, with a comment `// goal not reached (...)` in the recorded file. Steps that changed nothing are left out of the spec and shown as comments in the recorded file. The goals are the hints of the scenes, so `pdg narrate <demo>` (or `--narrate`) writes the narrations next. Details are in `.build/<demo>/author.json`. The model decides when a goal is done: say in the goal what the end state is (for example "from September 1 to September 30"), and look at the result before you make the video.

### Changing one scene in place

```
node bin/pdg.js author <demo> --replace <scene> --goal "pick September 2026 in the date menu"
node bin/pdg.js author <demo> --after <scene> --goal "open the export menu"
```

With `--append`, `--after <scene>` or `--replace <scene>` the browser is first brought to that point: the spec statements before it are run in the new browser (the first `page.goto` is left out, because the browser already opens the start URL; `demo.scene`, `demo.wait` and `demo.end` do nothing there). `--replace` runs up to the scene's marker, `--after` up to the end of the scene, `--append` up to `demo.end()`. Then the goals run from there. The output says how many statements were replayed. `--fresh` skips the replay and starts from the URL, as before.

`--replace <scene>` takes exactly one goal. The scene keeps its marker, id, narration and caption; its statements are replaced by the new ones and its `ai` hint becomes the goal. Rewrite the narration afterwards with `pdg narrate <demo> --regenerate <scene>`.

The replay runs the statements as plain JavaScript in one function, with `page`, `expect` and `demo` defined (TypeScript types are taken out on Node 22.13 or newer). A statement that uses a variable defined outside the test (for example a URL built at the top of the file) cannot run there; the error says "could not bring the browser to ..." and names the failure. Use `--fresh` then, or move the value into the test.

## pdg author-probe (experiment)
````

**Change 4:** `docs/ai-quickstart.md`
Identifier: the block that starts near line 41 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

- A demo that does not exist is created as a bare demo (`--url` needed); a spec that already has statements needs `--append`, `--after <scene>` or `--replace <scene>` (or the terminal asks). The old spec is saved to `.build/<demo>/spec.before-stitch.ts`. `--dry-run` records without changing the spec.
- The goals run in one browser session, in order. The first goal that is not reached stops the run; what it did is kept with a comment in `.build/<demo>/codegen.ts`.
- **Write the end state into the goal** ("from September 1 to September 30"). The model decides itself when a goal is done, and it can be wrong.
```
Replace with:
```markdown

- A demo that does not exist is created as a bare demo (`--url` needed); a spec that already has statements needs `--append`, `--after <scene>` or `--replace <scene>` (or the terminal asks). The old spec is saved to `.build/<demo>/spec.before-stitch.ts`. `--dry-run` records without changing the spec.
- With `--append`, `--after` or `--replace` the spec is first replayed up to that point, so the goals start where the new steps go. `--replace <scene> --goal "..."` re-records one scene in place (one goal). `--fresh` starts from the URL instead.
- The goals run in one browser session, in order. The first goal that is not reached stops the run; what it did is kept with a comment in `.build/<demo>/codegen.ts`.
- **Write the end state into the goal** ("from September 1 to September 30"). The model decides itself when a goal is done, and it can be wrong.
```

**Change 5:** `docs/ai-quickstart.md`
Identifier: the block that starts near line 63 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

- `pdg narrate <demo> --rewrite` rewrites scenes that already have a narration, using the old text as the hint.
- `pdg run <demo> --narrate` narrates first, then runs the pipeline.
- To change the narration of one scene, edit it in the spec; `pdg run` then re-runs only what depends on it.
```
Replace with:
```markdown

- `pdg narrate <demo> --rewrite` rewrites scenes that already have a narration, using the old text as the hint.
- `pdg narrate <demo> --regenerate <scene> --instruction "shorter"` rewrites one scene with an instruction; add `--caption` to write only the on-screen caption.
- `pdg run <demo> --narrate` narrates first, then runs the pipeline.
- To change the narration of one scene, edit it in the spec; `pdg run` then re-runs only what depends on it.
```

**Change 6:** `docs/ui.md`
Identifier: the block that starts near line 71 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
| `narrate` | `level`, `dryRun`, `samples`, `regenerate` (list of scene ids), `rewrite` |
| `stitch` | `placement`, `dryRun` |
| `codegen` | `url`, `placement`, `noStitch`, `dryRun`, `loadStorage`, `saveStorage` |
| `author` | `url`, `goals` (list, at least one), `steps`, `vision`, `headed`, `loadStorage`, `placement`, `dryRun`, `narrate` |

`codegen` and `author --headed` open a browser window on your desktop, as from the terminal. A command never asks a question: when the spec already has statements, `stitch`, `codegen` and `author` need a `placement`.
```
Replace with:
```markdown
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
| `narrate` | `level`, `dryRun`, `samples`, `regenerate` (list of scene ids), `rewrite`, `instruction`, `caption` |
| `stitch` | `placement`, `dryRun` |
| `codegen` | `url`, `placement`, `noStitch`, `dryRun`, `loadStorage`, `saveStorage` |
| `author` | `url`, `goals` (list, at least one), `steps`, `vision`, `headed`, `loadStorage`, `placement`, `fresh`, `dryRun`, `narrate` |

`codegen` and `author --headed` open a browser window on your desktop, as from the terminal. A command never asks a question: when the spec already has statements, `stitch`, `codegen` and `author` need a `placement`.
```

**Verify:** `grep -c "Changing one scene in place" docs/ai.md` prints `1`. `grep -c "fresh" docs/ui.md` prints `1`. `npm run check` shows no failed test and ends with `Tests  648 passed (648)`.

---

## Review gate (human)

Try it on a demo that already has scenes, with your llama.cpp model:

```
node bin/pdg.js author <demo> --replace <scene> --goal "<what the scene should do now>" --headed
node bin/pdg.js narrate <demo> --regenerate <scene> --instruction "shorter, mention <something>" --dry-run
node bin/pdg.js narrate <demo> --regenerate <scene> --caption --dry-run
```

Check three things and report back:

1. The browser reaches the start of the scene before the goal runs (watch with `--headed`). If the replay fails, paste the error: it shows which statements cannot be replayed in your specs.
2. After `--replace`, `git diff` shows only that scene's statements and its `ai` hint changed.
3. The instruction and caption outputs follow what you asked. If the caption is too long or reads like narration, the `caption` style in `ai.styles` is the place to tune it.

After this, P2-3 (the chat loop on the server) uses these commands as the tools `reauthor_scene`, `rewrite_narration` and `write_caption`.
