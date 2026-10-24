# prd-demo-gen — E4 Implementation Plan (Captions)

**Scope:** turn `timeline.json` into `captions.srt`: split caption text into cues (sentences first, then clauses, then words), wrap into lines, distribute each narrated scene's audio duration over its cues proportionally to character count, merge cues that would be shorter than `minCueMs`, apply `syncOffsetMs`, avoid overlaps. Plus the real `pdg captions <demo>` command.
**Exit criteria:** golden tests pass on fixtures; `pdg captions sample-site` writes an SRT that ffprobe can read and whose cues match the narration timing.

## Design rules (already decided)

- Caption text per scene = `timeline.scenes[].caption` (the caption override if given, otherwise the narration). Silent scenes have no cues.
- Cue times are in VIDEO time: `timeline time + syncOffsetMs` (the audio clips are placed with the same offset in E5, so captions and voice stay together).
- A narrated scene's cues are contiguous: the first cue starts at `narrationStartMs + syncOffsetMs`, the last ends at `narrationStartMs + audioMs + syncOffsetMs`.
- A cue holds at most `maxLines` lines of at most `maxCharsPerLine` characters (greedy word wrap; a single word longer than the line width sits alone on its line).
- `minCueMs` is enforced by merging a too-short cue into its previous neighbour (else its next neighbour) when the merged text still fits; if it cannot be merged it stays short (best effort).
- Cross-scene overlaps are removed by shortening the earlier cue.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy code exactly. Do not rename, reformat, "improve" or add imports/comments that are not shown.
3. Do not change any version number or any file from E0 to E3 unless a prompt says so.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output. Do not fix it by editing other files.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest.

Prompts must be run in order.

---

## Prompt 1: src/captions/text.ts

**Context:** Pure text functions. `wrapLines` is a greedy word wrap. `splitIntoCues` splits text at sentence ends (`.`, `!`, `?` followed by whitespace); a sentence that does not fit in `maxLines` lines is split at clause boundaries (`,` `;` `:` followed by whitespace) and packed greedily; a clause that still does not fit is split by words. `mergeShortCues` merges cues whose proportional duration (by character count) is below `minCueMs`.
**Target File:** `src/captions/text.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file (and folder) with exactly this content.
```ts
export function wrapLines(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current === '') {
      current = word;
    } else if (current.length + 1 + word.length <= width) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}

function hardSplit(text: string, fits: (t: string) => boolean): string[] {
  const pieces: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter((w) => w.length > 0)) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (fits(candidate)) {
      current = candidate;
    } else {
      if (current !== '') pieces.push(current);
      current = word;
    }
  }
  if (current !== '') pieces.push(current);
  return pieces;
}

function splitLong(unit: string, fits: (t: string) => boolean): string[] {
  const out: string[] = [];
  let current = '';
  for (const clause of unit.split(/(?<=[,;:])\s+/)) {
    const candidate = current === '' ? clause : `${current} ${clause}`;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current !== '') out.push(current);
    if (fits(clause)) {
      current = clause;
      continue;
    }
    const pieces = hardSplit(clause, fits);
    out.push(...pieces.slice(0, -1));
    current = pieces[pieces.length - 1];
  }
  if (current !== '') out.push(current);
  return out;
}

export function splitIntoCues(text: string, width: number, maxLines: number): string[] {
  const fits = (t: string): boolean => wrapLines(t, width).length <= maxLines;
  const cues: string[] = [];
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const sentence of sentences) {
    if (fits(sentence)) cues.push(sentence);
    else cues.push(...splitLong(sentence, fits));
  }
  return cues;
}

export function mergeShortCues(
  texts: string[],
  totalMs: number,
  minCueMs: number,
  fits: (t: string) => boolean,
): string[] {
  const cues = [...texts];
  let i = 0;
  while (i < cues.length && cues.length > 1) {
    const total = cues.reduce((sum, c) => sum + c.length, 0);
    const durationMs = (totalMs * cues[i].length) / total;
    if (durationMs >= minCueMs) {
      i++;
      continue;
    }
    if (i > 0 && fits(`${cues[i - 1]} ${cues[i]}`)) {
      cues.splice(i - 1, 2, `${cues[i - 1]} ${cues[i]}`);
      i -= 1;
      continue;
    }
    if (i < cues.length - 1 && fits(`${cues[i]} ${cues[i + 1]}`)) {
      cues.splice(i, 2, `${cues[i]} ${cues[i + 1]}`);
      continue;
    }
    i++;
  }
  return cues;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 2: tests/captions-text.test.ts

**Context:** Tests for the text functions, with hand-computed expectations.
**Target File:** `tests/captions-text.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import { mergeShortCues, splitIntoCues, wrapLines } from '../src/captions/text';

describe('wrapLines', () => {
  it('wraps greedily at the width', () => {
    expect(wrapLines('First, we load the four Search Console exports.', 42)).toEqual([
      'First, we load the four Search Console',
      'exports.',
    ]);
  });

  it('returns no lines for empty text', () => {
    expect(wrapLines('   ', 42)).toEqual([]);
  });

  it('puts a word longer than the width on its own line', () => {
    expect(wrapLines('a verylongwordhere b', 5)).toEqual(['a', 'verylongwordhere', 'b']);
  });
});

describe('splitIntoCues', () => {
  it('splits at sentence ends', () => {
    expect(splitIntoCues('Hello there. How are you today?', 42, 2)).toEqual([
      'Hello there.',
      'How are you today?',
    ]);
  });

  it('keeps a sentence that fits in the allowed lines as one cue', () => {
    expect(splitIntoCues('First, we load the four Search Console exports.', 42, 2)).toEqual([
      'First, we load the four Search Console exports.',
    ]);
  });

  it('splits a long sentence at clause boundaries', () => {
    expect(splitIntoCues('Open the menu, then pick the report, and export it.', 20, 1)).toEqual([
      'Open the menu,',
      'then pick the',
      'report,',
      'and export it.',
    ]);
  });

  it('falls back to splitting by words', () => {
    expect(splitIntoCues('one two three four five six', 10, 1)).toEqual(['one two', 'three four', 'five six']);
  });

  it('returns no cues for blank text', () => {
    expect(splitIntoCues('   ', 20, 2)).toEqual([]);
  });
});

describe('mergeShortCues', () => {
  const fitsAll = (t: string): boolean => t.length <= 84;

  it('merges a short first cue into the next one', () => {
    expect(
      mergeShortCues(['Hi.', 'Yes.', 'Okay then, let us begin the tour now.'], 6000, 800, fitsAll),
    ).toEqual(['Hi. Yes.', 'Okay then, let us begin the tour now.']);
  });

  it('prefers merging into the previous cue', () => {
    expect(mergeShortCues(['This is a long sentence.', 'Ok.'], 3000, 800, (t) => t.length <= 40)).toEqual([
      'This is a long sentence. Ok.',
    ]);
  });

  it('leaves a short cue alone when merging would not fit', () => {
    expect(mergeShortCues(['Hello there friend.', 'Ok.'], 2200, 800, (t) => t.length <= 20)).toEqual([
      'Hello there friend.',
      'Ok.',
    ]);
  });

  it('never merges a single cue', () => {
    expect(mergeShortCues(['Hi.'], 100, 800, fitsAll)).toEqual(['Hi.']);
  });
});
```

**Verify:** `npx vitest run tests/captions-text.test.ts` → `12 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 3: src/captions/srt.ts

**Context:** Builds cues from a timeline and formats SRT. For each narrated scene (has `narrationStartMs`, a `caption` and `audioMs > 0`): cues come from `splitIntoCues`, then `mergeShortCues`, then times are assigned by cumulative character share: `boundary_i = base + round(audioMs * cumulativeChars_i / totalChars)` with `base = narrationStartMs + syncOffsetMs` (each boundary clamped to `>= 0`). Then overlaps between consecutive cues are removed by shortening the earlier cue, and zero-length cues are dropped. `formatSrt` returns an empty string for no cues, otherwise blocks separated by a blank line, with a trailing newline.
**Target File:** `src/captions/srt.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import type { TimelineFile } from '../schemas/index';
import { mergeShortCues, splitIntoCues, wrapLines } from './text';

export interface Cue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface CueOptions {
  maxCharsPerLine: number;
  maxLines: number;
  minCueMs: number;
  syncOffsetMs: number;
}

export function formatSrtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const millis = total % 1000;
  const pad = (n: number, width: number): string => String(n).padStart(width, '0');
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)},${pad(millis, 3)}`;
}

export function formatSrt(cues: Cue[]): string {
  if (cues.length === 0) return '';
  const blocks = cues.map(
    (c, i) => `${i + 1}\n${formatSrtTime(c.startMs)} --> ${formatSrtTime(c.endMs)}\n${c.text}`,
  );
  return blocks.join('\n\n') + '\n';
}

export function buildCues(timeline: TimelineFile, o: CueOptions): Cue[] {
  const fits = (t: string): boolean => wrapLines(t, o.maxCharsPerLine).length <= o.maxLines;
  const cues: Cue[] = [];

  for (const scene of timeline.scenes) {
    if (scene.narrationStartMs === null || scene.caption === null || scene.audioMs <= 0) continue;
    const base = scene.narrationStartMs + o.syncOffsetMs;
    const pieces = mergeShortCues(
      splitIntoCues(scene.caption, o.maxCharsPerLine, o.maxLines),
      scene.audioMs,
      o.minCueMs,
      fits,
    );
    const total = pieces.reduce((sum, p) => sum + p.length, 0);
    if (total === 0) continue;

    let cumulative = 0;
    let start = Math.max(0, base);
    for (const piece of pieces) {
      cumulative += piece.length;
      const end = Math.max(0, base + Math.round((scene.audioMs * cumulative) / total));
      cues.push({ startMs: start, endMs: end, text: wrapLines(piece, o.maxCharsPerLine).join('\n') });
      start = end;
    }
  }

  for (let i = 1; i < cues.length; i++) {
    if (cues[i].startMs < cues[i - 1].endMs) {
      cues[i - 1].endMs = Math.max(cues[i].startMs, cues[i - 1].startMs);
    }
  }
  return cues.filter((c) => c.endMs > c.startMs);
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 4: tests/captions-srt.test.ts

**Context:** Golden tests for `formatSrtTime`, `formatSrt` and `buildCues`, including the committed fixture timeline (`fixtures/gsc/timeline.json`).
**Target File:** `tests/captions-srt.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { buildCues, formatSrt, formatSrtTime, type CueOptions } from '../src/captions/srt';
import { TimelineFileSchema, type TimelineFile } from '../src/schemas/index';

const o: CueOptions = { maxCharsPerLine: 42, maxLines: 2, minCueMs: 800, syncOffsetMs: 0 };

const fixtureTimeline = () =>
  readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'timeline.json'), TimelineFileSchema);

function timelineOf(
  scenes: { narrationStartMs: number | null; audioMs: number; caption: string | null }[],
): TimelineFile {
  return {
    version: 1,
    demo: 'd',
    video: 'video.webm',
    size: { width: 1280, height: 800 },
    preRollMs: 0,
    scenes: scenes.map((s, i) => ({
      id: `scene-${i + 1}`,
      startMs: 0,
      narrationStartMs: s.narrationStartMs,
      audioMs: s.audioMs,
      endMs: 100000,
      caption: s.caption,
      text: s.caption,
    })),
  };
}

describe('formatSrtTime', () => {
  it('formats hours, minutes, seconds and milliseconds, clamping negatives', () => {
    expect(formatSrtTime(0)).toBe('00:00:00,000');
    expect(formatSrtTime(3723004)).toBe('01:02:03,004');
    expect(formatSrtTime(-20)).toBe('00:00:00,000');
  });
});

describe('formatSrt', () => {
  it('produces numbered blocks separated by blank lines', () => {
    const srt = formatSrt([
      { startMs: 1000, endMs: 2200, text: 'Hello there.' },
      { startMs: 2200, endMs: 4000, text: 'How are you today?' },
    ]);
    expect(srt).toBe(
      '1\n00:00:01,000 --> 00:00:02,200\nHello there.\n\n2\n00:00:02,200 --> 00:00:04,000\nHow are you today?\n',
    );
  });

  it('returns an empty string for no cues', () => {
    expect(formatSrt([])).toBe('');
  });
});

describe('buildCues', () => {
  it('builds the golden cues for the fixture timeline', () => {
    expect(buildCues(fixtureTimeline(), o)).toEqual([
      { startMs: 1200, endMs: 4040, text: 'First, we load the four Search Console\nexports.' },
      { startMs: 4440, endMs: 8540, text: 'Choose a date range and compare it with\nthe previous period.' },
      { startMs: 9390, endMs: 14590, text: 'Page filters let us focus on a group of\npages, for example URLs containing "tool".' },
    ]);
  });

  it('shifts every cue by syncOffsetMs', () => {
    const cues = buildCues(fixtureTimeline(), { ...o, syncOffsetMs: 60 });
    expect(cues.map((c) => [c.startMs, c.endMs])).toEqual([
      [1260, 4100],
      [4500, 8600],
      [9450, 14650],
    ]);
  });

  it('splits sentences and distributes the audio duration by character count', () => {
    const t = timelineOf([{ narrationStartMs: 1000, audioMs: 3000, caption: 'Hello there. How are you today?' }]);
    expect(buildCues(t, o)).toEqual([
      { startMs: 1000, endMs: 2200, text: 'Hello there.' },
      { startMs: 2200, endMs: 4000, text: 'How are you today?' },
    ]);
  });

  it('merges cues shorter than minCueMs', () => {
    const t = timelineOf([
      { narrationStartMs: 0, audioMs: 6000, caption: 'Hi. Yes. Okay then, let us begin the tour now.' },
    ]);
    expect(buildCues(t, o)).toEqual([
      { startMs: 0, endMs: 1067, text: 'Hi. Yes.' },
      { startMs: 1067, endMs: 6000, text: 'Okay then, let us begin the tour now.' },
    ]);
  });

  it('clamps times at zero with a negative syncOffsetMs', () => {
    const t = timelineOf([{ narrationStartMs: 20, audioMs: 1000, caption: 'Hi.' }]);
    expect(buildCues(t, { ...o, syncOffsetMs: -50 })).toEqual([{ startMs: 0, endMs: 970, text: 'Hi.' }]);
  });

  it('removes overlaps between scenes by shortening the earlier cue', () => {
    const t = timelineOf([
      { narrationStartMs: 0, audioMs: 3000, caption: 'Hello.' },
      { narrationStartMs: 2000, audioMs: 1000, caption: 'World.' },
    ]);
    expect(buildCues(t, o).map((c) => [c.startMs, c.endMs])).toEqual([
      [0, 2000],
      [2000, 3000],
    ]);
  });

  it('skips silent scenes and scenes without audio', () => {
    const t = timelineOf([
      { narrationStartMs: null, audioMs: 0, caption: null },
      { narrationStartMs: 500, audioMs: 0, caption: 'Hello.' },
    ]);
    expect(buildCues(t, o)).toEqual([]);
  });
});
```

**Verify:** `npx vitest run tests/captions-srt.test.ts` → `10 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 5: src/stages/captions.ts

**Context:** The captions stage reads `.build/<demo>/timeline.json`, takes the caption settings and `syncOffsetMs` from the config, and writes `.build/<demo>/captions.srt` (an empty file if there are no narrated scenes).
**Target File:** `src/stages/captions.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { buildCues, formatSrt, type Cue } from '../captions/srt';
import { TimelineFileSchema, type Config } from '../schemas/index';

export interface CaptionsOptions {
  root?: string;
  config?: Config;
}

export interface CaptionsResult {
  cues: Cue[];
  file: string;
}

export function captionsStage(demo: string, opts: CaptionsOptions = {}): CaptionsResult {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const timelinePath = path.join(dir, 'timeline.json');
  if (!fs.existsSync(timelinePath)) {
    throw new Error(`${timelinePath} not found; run "pdg record ${demo}" first`);
  }
  const timeline = readJson(timelinePath, TimelineFileSchema);
  const config = opts.config ?? loadConfig(root);
  const cues = buildCues(timeline, {
    maxCharsPerLine: config.captions.maxCharsPerLine,
    maxLines: config.captions.maxLines,
    minCueMs: config.captions.minCueMs,
    syncOffsetMs: config.syncOffsetMs,
  });
  const file = path.join(dir, 'captions.srt');
  fs.writeFileSync(file, formatSrt(cues));
  return { cues, file };
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 6: tests/captions-stage.test.ts

**Context:** Tests the stage in a temporary project root using the fixture timeline; checks the exact SRT text.
**Target File:** `tests/captions-stage.test.ts` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../src/io';
import { captionsStage } from '../src/stages/captions';
import { TimelineFileSchema, resolveConfig } from '../src/schemas/index';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-cap-'));
  const timeline = readJson(path.join(process.cwd(), 'fixtures', 'gsc', 'timeline.json'), TimelineFileSchema);
  writeJson(path.join(buildDir('gsc-insight', root), 'timeline.json'), TimelineFileSchema, timeline);
  return root;
}

const GOLDEN = [
  '1',
  '00:00:01,200 --> 00:00:04,040',
  'First, we load the four Search Console',
  'exports.',
  '',
  '2',
  '00:00:04,440 --> 00:00:08,540',
  'Choose a date range and compare it with',
  'the previous period.',
  '',
  '3',
  '00:00:09,390 --> 00:00:14,590',
  'Page filters let us focus on a group of',
  'pages, for example URLs containing "tool".',
  '',
].join('\n');

describe('captionsStage', () => {
  it('writes the golden SRT for the fixture timeline', () => {
    const root = makeRoot();
    const result = captionsStage('gsc-insight', { root, config: resolveConfig({}) });
    expect(result.cues).toHaveLength(3);
    expect(fs.readFileSync(result.file, 'utf8')).toBe(GOLDEN);
  });

  it('applies syncOffsetMs from the config', () => {
    const root = makeRoot();
    const result = captionsStage('gsc-insight', { root, config: resolveConfig({ syncOffsetMs: 100 }) });
    expect(fs.readFileSync(result.file, 'utf8').startsWith('1\n00:00:01,300 --> 00:00:04,140\n')).toBe(true);
  });

  it('fails clearly when timeline.json is missing', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-cap-'));
    expect(() => captionsStage('gsc-insight', { root: empty, config: resolveConfig({}) })).toThrow(/pdg record/);
  });
});
```

**Verify:** `npx vitest run tests/captions-stage.test.ts` → `3 passed`; `npx tsc --noEmit` → no output.

---

## Prompt 7: src/cli.ts

**Context:** Replace the `captions` placeholder with the real command. Three edits in the same file.
**Target File:** `src/cli.ts` (edit)

**Change 1:**
Identifier: the line `import { calibrateStage, formatCalibration } from './stages/calibrate';`
Instruction: add this line directly after it.
```ts
import { captionsStage } from './stages/captions';
```

**Change 2:**
Identifier: the line starting `const STAGES = [`
Instruction: replace that whole line with the following (`'captions'` is removed).
```ts
const STAGES = ['audio', 'render'] as const;
```

**Change 3:**
Identifier: the line `program` that directly precedes `.command('doctor')` (the start of the doctor command block)
Instruction: insert this block immediately BEFORE that `program` line (leave a blank line between the blocks).
```ts
program
  .command('captions <demo>')
  .description('build captions.srt from timeline.json')
  .action((demo: string) => {
    const result = captionsStage(demo);
    console.log(`${demo}: ${result.cues.length} cues -> ${result.file}`);
    if (result.cues.length === 0) console.warn('warning: no narrated scenes, captions.srt is empty');
  });
```

**Verify:**
```
npx tsc --noEmit
node bin/pdg.js --help
node bin/pdg.js captions sample-site
cat .build/sample-site/captions.srt
ffprobe -v error -show_entries format=duration -of csv=p=0 .build/sample-site/captions.srt
```
Expected: `tsc` no output; help lists `captions`; the command prints `sample-site: 2 cues -> .../captions.srt` (or a different count if the narration got split); the SRT has numbered blocks with at most 2 lines each; the ffprobe duration is about the end time of the last cue in seconds. This needs the `.build/sample-site/timeline.json` from the E3 gate; if it is missing, run `collect`, `synthesize` and `record` first.

---

## Prompt 8: docs/captions.md

**Context:** Documentation only.
**Target File:** `docs/captions.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
```markdown
# Captions

`node bin/pdg.js captions <demo>` reads `.build/<demo>/timeline.json` and writes `.build/<demo>/captions.srt`.

Rules
- On-screen text is the scene's `caption` option if you gave one, otherwise the narration text.
- Cues break at sentence ends first, then at commas/semicolons/colons, then between words, so that each cue fits `captions.maxLines` lines of `captions.maxCharsPerLine` characters.
- A scene's audio duration is shared between its cues in proportion to their character counts. The first cue starts when the narration starts and the last one ends when the audio ends.
- Cues shorter than `captions.minCueMs` are merged with a neighbour when the result still fits.
- All cue times include `syncOffsetMs`, so captions stay aligned with the audio that the audio stage places at the same offset.
- Styling (font, size, colours, margin) is applied when the video is rendered; see `captions` in `pdg.config.ts`.

Tuning in `pdg.config.ts`:

```ts
export default defineConfig({
  captions: { maxCharsPerLine: 38, maxLines: 2, minCueMs: 900 },
});
```
```

**Verify:** none.

---

## Review gate E4 (human)

Run:
```
npm test
npm run typecheck
node bin/pdg.js captions sample-site
cat .build/sample-site/captions.srt
```
Check:
1. `npm test`: 23 test files, 141 tests, all passed (116 from E0 to E3, plus 12 + 10 + 3 = 25).
2. `typecheck` is silent.
3. In `captions.srt`: text matches the narration of `sample-site` (second scene shows the caption override "Works inside an iframe too."), cues do not overlap, times are in order, lines are not longer than 42 characters.
4. Set `syncOffsetMs` in `pdg.config.ts` if you have not yet. From your five calibration runs (44, 46, 69, 77, 78 ms; two clusters because the video frames land on a 33 ms grid) the mean is about 63 ms, so I recommend `syncOffsetMs: 62` (worst-case error about 17 ms either way; the median 69 is also acceptable). Then re-run `captions` and confirm the times shifted by that amount.
5. Optional: add a test scene with a long narration (about 150 characters with commas) to the sample spec, run `collect`, `synthesize`, `record`, `captions`, and look at how the cues break. Tell me if the breaks look unnatural; the splitting rules are easy to adjust. Revert the sample spec afterwards.

If anything fails, send me the failing prompt number and the full output. Do not continue to E5 until E4 is green. E5 (audio track builder, loudness, ffmpeg render with burned captions, muxing, draft mode, dry run) is the stage that produces the final mp4, and it will use `syncOffsetMs`, the trim-at-last-scene-end rule and the calibration beep check I deferred from E3.
