# prd-demo-gen — P2-5 (phase 2, step 5: redo one stage, then continue)

**Scope:** work on one stage, above all the audio, without making the whole video each time; see which stages are out of date and continue when you are ready. Needs P2-4.

**What changes:**

1. A voice for one scene: `await demo.scene('intro', '...', { voice: 'bf_emma' })`. Optional; without it the scene uses `tts.voice`. Changing it makes only that scene's audio again. `pdg scene <demo> <id> --voice <name>` / `--clear voice`, and a Voice field in the Scenes tab.
2. `pdg status <demo>`: each stage up to date, out of date or not run, and why, without running anything. A stage after an out-of-date stage is out of date too ("waits for ..."). A render made as a quick draft, or audio made with the mock voice, counts as up to date and says so.
3. `pdg run --redo-audio <ids>`: makes the audio of those scenes again even when nothing changed; with `--to synthesize` nothing is recorded or rendered.
4. The Run & preview tab shows the status with a **Run up to <stage>** button for each stage that is out of date (`GET /api/demos/<demo>/status`).
5. Chat: new tools `pipeline_status`, `set_voice` (one scene or the whole demo; writes the spec or `demo.config.json`), `regenerate_audio` (asks first), and `run_demo` takes `from` and `to`. The system prompt lists the voice and the pipeline status, and tells the model to say which stages are out of date after a change instead of running them. The tool check gets four requests for the new tools (14 in all); run it again with your model.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Change only the files named in **Target Files**.
2. Copy content exactly. Do not rename, reformat or "improve". Keep the indentation of the blocks.
3. A **Find** block must be found exactly once in the file. If it is not found, or found more than once, STOP and paste the block and the file.
4. Run the Verify commands. If any output differs from what the Verify line says, STOP and paste the full output.

Prompts must be run in order. The test counts assume the end-to-end tests run and the interface is built (`ui/dist/` exists), as for `npm run check` today.

This plan was checked by applying every change, in order, to a clean clone with P2-4 applied and running each Verify; the result matched the reference implementation file for file.

---

## Prompt 1: a voice for one scene, and making chosen audio again

**Context:** The marker option `voice` from the runtime types and the collector (written to `narration.json` only when given) to the speech request; `sceneHash` takes the voice, so `lint` and `record` check the audio against the scene's own voice. `pdg scene` and the UI job API can set and clear it. `synthesizeStage` gets `redo` (scene ids to make again even when cached). Two existing tests used `voice` as the example of an unknown option; they use `speed` now.
**Target Files:** `src/runtime/types.ts`, `src/runtime/collector.ts`, `src/schemas/narration.ts`, `src/tts/scene-hash.ts`, `src/stages/synthesize.ts`, `src/lint.ts`, `src/runtime/record-demo.ts`, `src/ast/edits.ts`, `src/ast/scene-edit.ts`, `src/stages/spec-tools.ts`, `src/ui/commands.ts`, `tests/scene-voice.test.ts` (new), `tests/synthesize.test.ts`, `tests/scene-edit.test.ts`, `tests/ui-commands.test.ts`

**Change 1:** `src/runtime/types.ts`
Identifier: the block that starts near line 8 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
```
Replace with:
```ts
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: number;
  offsetMs?: number;
```

**Change 2:** `src/runtime/collector.ts`
Identifier: the block that starts near line 38 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      throw new Error(`demo.scene "${id}": narration must be non-empty text, or omitted/null for a silent scene`);
    }
    for (const key of ['caption', 'tts'] as const) {
      const value = opts[key];
      if (value !== undefined && value.trim() === '') {
```
Replace with:
```ts
      throw new Error(`demo.scene "${id}": narration must be non-empty text, or omitted/null for a silent scene`);
    }
    for (const key of ['caption', 'tts', 'voice'] as const) {
      const value = opts[key];
      if (value !== undefined && value.trim() === '') {
```

**Change 3:** `src/runtime/collector.ts`
Identifier: the block that starts near line 59 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      padMs: opts.padMs ?? null,
      offsetMs: opts.offsetMs ?? 0,
    });
  }
```
Replace with:
```ts
      padMs: opts.padMs ?? null,
      offsetMs: opts.offsetMs ?? 0,
      ...(opts.voice !== undefined ? { voice: opts.voice } : {}),
    });
  }
```

**Change 4:** `src/schemas/narration.ts`
Identifier: the block that starts near line 11 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  padMs: z.number().int().min(0).nullable(),
  offsetMs: z.number().int().min(0),
});

```
Replace with:
```ts
  padMs: z.number().int().min(0).nullable(),
  offsetMs: z.number().int().min(0),
  // a voice for this scene only; without it the scene uses tts.voice
  voice: z.string().min(1).optional(),
});

```

**Change 5:** `src/tts/scene-hash.ts`
Identifier: the block that starts near line 7 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

export function sceneHash(text: string, config: Config): string {
  return `sha256:${cacheKey({
    text,
    model: config.tts.model,
    voice: config.tts.voice,
    speed: config.tts.speed,
    format: config.tts.format,
```
Replace with:
```ts
}

export function sceneHash(text: string, config: Config, voice: string = config.tts.voice): string {
  return `sha256:${cacheKey({
    text,
    model: config.tts.model,
    voice,
    speed: config.tts.speed,
    format: config.tts.format,
```

**Change 6:** `src/stages/synthesize.ts`
Identifier: the block that starts near line 22 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  force?: boolean;
  only?: string;
}

```
Replace with:
```ts
  force?: boolean;
  only?: string;
  // scenes to synthesize again even when their text and voice did not change (the others use the cache)
  redo?: string[];
}

```

**Change 7:** `src/stages/synthesize.ts`
Identifier: the block that starts near line 47 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    throw new Error(`--only: "${opts.only}" is not a narrated scene`);
  }

  const durationsFile = path.join(dir, 'durations.json');
```
Replace with:
```ts
    throw new Error(`--only: "${opts.only}" is not a narrated scene`);
  }
  for (const id of opts.redo ?? []) {
    if (!narrated.some((s) => s.id === id)) {
      throw new Error(`--redo-audio: "${id}" is not a narrated scene (narrated: ${narrated.map((s) => s.id).join(', ') || 'none'})`);
    }
  }

  const durationsFile = path.join(dir, 'durations.json');
```

**Change 8:** `src/stages/synthesize.ts`
Identifier: the block that starts near line 59 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  for (const scene of narrated) {
    const text = speechText(scene.tts ?? (scene.narration as string), config);
    const hash = sceneHash(text, config);
    const relFile = `audio/${scene.id}.wav`;
    const absFile = path.join(dir, relFile);
```
Replace with:
```ts
  for (const scene of narrated) {
    const text = speechText(scene.tts ?? (scene.narration as string), config);
    const voice = scene.voice ?? config.tts.voice;
    const hash = sceneHash(text, config, voice);
    const relFile = `audio/${scene.id}.wav`;
    const absFile = path.join(dir, relFile);
```

**Change 9:** `src/stages/synthesize.ts`
Identifier: the block that starts near line 73 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    }

    if (old !== undefined && haveOld && !opts.force && old.hash === hash) {
      scenes[scene.id] = old;
      rows.push({ id: scene.id, chars: text.length, durationMs: old.durationMs, status: 'cached' });
```
Replace with:
```ts
    }

    if (old !== undefined && haveOld && !opts.force && !(opts.redo ?? []).includes(scene.id) && old.hash === hash) {
      scenes[scene.id] = old;
      rows.push({ id: scene.id, chars: text.length, durationMs: old.durationMs, status: 'cached' });
```

**Change 10:** `src/stages/synthesize.ts`
Identifier: the block that starts near line 81 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    const audio = await provider.synthesize({
      text,
      voice: config.tts.voice,
      model: config.tts.model,
      format: config.tts.format,
```
Replace with:
```ts
    const audio = await provider.synthesize({
      text,
      voice,
      model: config.tts.model,
      format: config.tts.format,
```

**Change 11:** `src/lint.ts`
Identifier: the block that starts near line 61 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      continue;
    }
    const expected = sceneHash(speechText(scene.tts ?? scene.narration, config), config);
    if (entry.hash !== expected) {
      issues.push({
```
Replace with:
```ts
      continue;
    }
    const expected = sceneHash(speechText(scene.tts ?? scene.narration, config), config, scene.voice ?? config.tts.voice);
    if (entry.hash !== expected) {
      issues.push({
```

**Change 12:** `src/runtime/record-demo.ts`
Identifier: the block that starts near line 85 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
          throw new Error(`record: no audio for scene "${id}"; run "pdg synthesize ${run.demo}" first`);
        }
        if (entry.hash !== sceneHash(text, run.config)) {
          throw new Error(
            `record: audio for scene "${id}" is out of date (text or settings changed); run "pdg synthesize ${run.demo}"`,
```
Replace with:
```ts
          throw new Error(`record: no audio for scene "${id}"; run "pdg synthesize ${run.demo}" first`);
        }
        if (entry.hash !== sceneHash(text, run.config, opts?.voice ?? run.config.tts.voice)) {
          throw new Error(
            `record: audio for scene "${id}" is out of date (text or settings changed); run "pdg synthesize ${run.demo}"`,
```

**Change 13:** `src/ast/edits.ts`
Identifier: the block that starts near line 13 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    caption: z.string().optional(),
    tts: z.string().optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
```
Replace with:
```ts
    caption: z.string().optional(),
    tts: z.string().optional(),
    voice: z.string().optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
```

**Change 14:** `src/ast/edits.ts`
Identifier: the block that starts near line 101 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      errors.push(`${label}: narration is empty`);
    }
    for (const key of ['caption', 'tts', 'ai'] as const) {
      const value = edit[key];
      if (value !== undefined && oneLine(value) === '') errors.push(`${label}: ${key} is empty`);
```
Replace with:
```ts
      errors.push(`${label}: narration is empty`);
    }
    for (const key of ['caption', 'tts', 'voice', 'ai'] as const) {
      const value = edit[key];
      if (value !== undefined && oneLine(value) === '') errors.push(`${label}: ${key} is empty`);
```

**Change 15:** `src/ast/edits.ts`
Identifier: the block that starts near line 114 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  if (edit.caption !== undefined) options.push(`caption: ${tsString(oneLine(edit.caption))}`);
  if (edit.tts !== undefined) options.push(`tts: ${tsString(oneLine(edit.tts))}`);
  if (edit.padMs !== undefined) options.push(`padMs: ${edit.padMs}`);
  if (edit.offsetMs !== undefined) options.push(`offsetMs: ${edit.offsetMs}`);
```
Replace with:
```ts
  if (edit.caption !== undefined) options.push(`caption: ${tsString(oneLine(edit.caption))}`);
  if (edit.tts !== undefined) options.push(`tts: ${tsString(oneLine(edit.tts))}`);
  if (edit.voice !== undefined) options.push(`voice: ${tsString(oneLine(edit.voice))}`);
  if (edit.padMs !== undefined) options.push(`padMs: ${edit.padMs}`);
  if (edit.offsetMs !== undefined) options.push(`offsetMs: ${edit.offsetMs}`);
```

**Change 16:** `src/ast/scene-edit.ts`
Identifier: the block that starts near line 9 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
```
Replace with:
```ts
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: number;
  offsetMs?: number;
```

**Change 17:** `src/ast/scene-edit.ts`
Identifier: the block that starts near line 19 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  caption?: string | null;
  tts?: string | null;
  padMs?: number | null;
  offsetMs?: number | null;
```
Replace with:
```ts
  caption?: string | null;
  tts?: string | null;
  voice?: string | null;
  padMs?: number | null;
  offsetMs?: number | null;
```

**Change 18:** `src/ast/scene-edit.ts`
Identifier: the block that starts near line 29 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

const STRING_OPTIONS = ['caption', 'tts', 'ai'] as const;
const NUMBER_OPTIONS = ['padMs', 'offsetMs'] as const;

```
Replace with:
```ts
}

const STRING_OPTIONS = ['caption', 'tts', 'voice', 'ai'] as const;
const NUMBER_OPTIONS = ['padMs', 'offsetMs'] as const;

```

**Change 19:** `src/stages/spec-tools.ts`
Identifier: the block that starts near line 59 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  caption?: string;
  tts?: string;
  padMs?: string;
  offsetMs?: string;
```
Replace with:
```ts
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: string;
  offsetMs?: string;
```

**Change 20:** `src/stages/spec-tools.ts`
Identifier: the block that starts near line 66 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

const CLEARABLE = ['caption', 'tts', 'padMs', 'offsetMs', 'ai'] as const;

function wholeNumber(value: string | undefined, flag: string): number | undefined {
```
Replace with:
```ts
}

const CLEARABLE = ['caption', 'tts', 'voice', 'padMs', 'offsetMs', 'ai'] as const;

function wholeNumber(value: string | undefined, flag: string): number | undefined {
```

**Change 21:** `src/stages/spec-tools.ts`
Identifier: the block that starts near line 82 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    caption: flags.caption,
    tts: flags.tts,
    padMs: wholeNumber(flags.padMs, '--pad-ms'),
    offsetMs: wholeNumber(flags.offsetMs, '--offset-ms'),
```
Replace with:
```ts
    caption: flags.caption,
    tts: flags.tts,
    voice: flags.voice,
    padMs: wholeNumber(flags.padMs, '--pad-ms'),
    offsetMs: wholeNumber(flags.offsetMs, '--offset-ms'),
```

**Change 22:** `src/ui/commands.ts`
Identifier: the block that starts near line 27 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      draft: z.boolean().optional(),
      headed: z.boolean().optional(),
      narrate: z.boolean().optional(),
    })
```
Replace with:
```ts
      draft: z.boolean().optional(),
      headed: z.boolean().optional(),
      redoAudio: z.array(Name).optional(),
      narrate: z.boolean().optional(),
    })
```

**Change 23:** `src/ui/commands.ts`
Identifier: the block that starts near line 116 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      break;
    case 'run':
      argv = ['run', demo, ...value(o.from, '--from'), ...value(o.to, '--to'), ...flag(o.force, '--force'), ...flag(o.mock, '--mock'), ...flag(o.draft, '--draft'), ...flag(o.headed, '--headed'), ...flag(o.narrate, '--narrate')];
      break;
    case 'lint':
```
Replace with:
```ts
      break;
    case 'run':
      argv = ['run', demo, ...value(o.from, '--from'), ...value(o.to, '--to'), ...flag(o.force, '--force'), ...flag(o.mock, '--mock'), ...flag(o.draft, '--draft'), ...flag(o.headed, '--headed'), ...(o.redoAudio !== undefined && o.redoAudio.length > 0 ? value(o.redoAudio.join(','), '--redo-audio') : []), ...flag(o.narrate, '--narrate')];
      break;
    case 'lint':
```

**Change 24:** `src/ui/commands.ts`
Identifier: the block that starts near line 147 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    caption: Text.optional(),
    tts: Text.optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
    ai: Text.optional(),
    clear: z.array(z.enum(['caption', 'tts', 'padMs', 'offsetMs', 'ai'])).optional(),
    rename: Name.optional(),
    remove: z.boolean().optional(),
```
Replace with:
```ts
    caption: Text.optional(),
    tts: Text.optional(),
    voice: Text.optional(),
    padMs: z.number().int().min(0).optional(),
    offsetMs: z.number().int().min(0).optional(),
    ai: Text.optional(),
    clear: z.array(z.enum(['caption', 'tts', 'voice', 'padMs', 'offsetMs', 'ai'])).optional(),
    rename: Name.optional(),
    remove: z.boolean().optional(),
```

**Change 25:** `src/ui/commands.ts`
Identifier: the block that starts near line 169 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    ...value(o.caption, '--caption'),
    ...value(o.tts, '--tts'),
    ...value(o.padMs, '--pad-ms'),
    ...value(o.offsetMs, '--offset-ms'),
```
Replace with:
```ts
    ...value(o.caption, '--caption'),
    ...value(o.tts, '--tts'),
    ...value(o.voice, '--voice'),
    ...value(o.padMs, '--pad-ms'),
    ...value(o.offsetMs, '--offset-ms'),
```

**Change 26:** `tests/scene-voice.test.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { updateScene } from '../src/ast/scene-edit';
import { buildDir, writeJson } from '../src/io';
import { SceneCollector } from '../src/runtime/collector';
import { NarrationFileSchema, resolveConfig, type NarrationScene } from '../src/schemas/index';
import { sceneChangeFromFlags } from '../src/stages/spec-tools';
import { synthesizeStage } from '../src/stages/synthesize';
import { MockProvider } from '../src/tts/mock-provider';
import type { TtsProvider, TtsRequest } from '../src/tts/provider';
import { sceneHash } from '../src/tts/scene-hash';
import { sceneArgv } from '../src/ui/commands';

class VoiceProvider implements TtsProvider {
  calls: string[] = [];
  private inner = new MockProvider();
  async synthesize(req: TtsRequest): Promise<Buffer> {
    this.calls.push(`${req.voice}: ${req.text}`);
    return this.inner.synthesize(req);
  }
}

const config = resolveConfig({ tts: { voice: 'af_heart' } });

function writeNarration(root: string, scenes: NarrationScene[]): void {
  writeJson(path.join(buildDir('demo-a', root), 'narration.json'), NarrationFileSchema, { version: 1, demo: 'demo-a', scenes });
}

const scene = (id: string, order: number, narration: string, voice?: string): NarrationScene => ({
  id,
  order,
  narration,
  caption: null,
  tts: null,
  padMs: null,
  offsetMs: 0,
  ...(voice !== undefined ? { voice } : {}),
});

describe('a voice for one scene', () => {
  it('is kept by the collector only when it is given', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.', { voice: 'bf_emma' });
    c.add('two', 'World.');
    expect(c.toFile().scenes.map((s) => s.voice)).toEqual(['bf_emma', undefined]);
    expect(() => c.add('three', 'x', { voice: ' ' })).toThrow('voice must be non-empty text');
  });

  it('is used for that scene, and changing it re-synthesizes only that scene', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-voice-'));
    const provider = new VoiceProvider();
    writeNarration(root, [scene('one', 0, 'Hello.'), scene('two', 1, 'World.', 'bf_emma')]);
    await synthesizeStage('demo-a', { root, config, provider });
    expect(provider.calls).toEqual(['af_heart: Hello.', 'bf_emma: World.']);

    writeNarration(root, [scene('one', 0, 'Hello.'), scene('two', 1, 'World.', 'am_adam')]);
    const rows = await synthesizeStage('demo-a', { root, config, provider });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'cached'], ['two', 'new']]);
    expect(provider.calls[2]).toBe('am_adam: World.');
    expect(sceneHash('Hello.', config)).toBe(sceneHash('Hello.', config, 'af_heart'));
  });

  it('is an option of the marker that pdg scene sets and clears', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-voice-')), 'd.spec.ts');
    fs.writeFileSync(file, ["import { test } from '../../src/demo-fixture';", "test('t', async ({ page, demo }) => {", "  await demo.scene('intro', 'Hi.', { padMs: 300 });", '});', ''].join('\n'));
    updateScene(file, 'intro', sceneChangeFromFlags({ voice: 'bf_emma' }));
    expect(fs.readFileSync(file, 'utf8')).toContain("await demo.scene('intro', 'Hi.', { voice: 'bf_emma', padMs: 300 });");
    updateScene(file, 'intro', sceneChangeFromFlags({ clear: 'voice' }));
    expect(fs.readFileSync(file, 'utf8')).toContain("await demo.scene('intro', 'Hi.', { padMs: 300 });");
    expect(sceneArgv('d', 'intro', { voice: 'bf_emma', clear: ['caption'] })).toEqual(['scene', 'd', 'intro', '--voice=bf_emma', '--clear=caption']);
  });
});
```

**Change 27:** `tests/synthesize.test.ts`
Identifier: the block that starts near line 122 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  });

  it('fails clearly when narration.json is missing or --only is unknown', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-synth-'));
```
Replace with:
```ts
  });

  it('redo synthesizes the given scenes again and keeps the cache for the others', async () => {
    const root = makeRoot(standard());
    const provider = new CountingProvider();
    await synthesizeStage('demo-a', { root, config, provider });
    const rows = await synthesizeStage('demo-a', { root, config, provider, redo: ['two'] });
    expect(rows.map((r) => [r.id, r.status])).toEqual([['one', 'cached'], ['two', 'new']]);
    expect(provider.calls).toEqual(['Hello there.', 'Spoken text.', 'Spoken text.']);
    await expect(synthesizeStage('demo-a', { root, config, provider, redo: ['three'] })).rejects.toThrow(
      '--redo-audio: "three" is not a narrated scene (narrated: one, two)',
    );
  });

  it('fails clearly when narration.json is missing or --only is unknown', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-synth-'));
```

**Change 28:** `tests/scene-edit.test.ts`
Identifier: the block that starts near line 100 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect(() => sceneChangeFromFlags({ narration: 'x', silent: true })).toThrow(/only one of --narration and --silent/);
    expect(() => sceneChangeFromFlags({ padMs: '1.5' })).toThrow(/--pad-ms must be a whole number/);
    expect(() => sceneChangeFromFlags({ clear: 'voice' })).toThrow(/unknown option "voice"/);
    expect(() => sceneChangeFromFlags({ caption: 'x', clear: 'caption' })).toThrow(/do not also set it/);
    expect(() => sceneChangeFromFlags({})).toThrow(/nothing to change/);
```
Replace with:
```ts
    expect(() => sceneChangeFromFlags({ narration: 'x', silent: true })).toThrow(/only one of --narration and --silent/);
    expect(() => sceneChangeFromFlags({ padMs: '1.5' })).toThrow(/--pad-ms must be a whole number/);
    expect(() => sceneChangeFromFlags({ clear: 'speed' })).toThrow(/unknown option "speed"/);
    expect(() => sceneChangeFromFlags({ caption: 'x', clear: 'caption' })).toThrow(/do not also set it/);
    expect(() => sceneChangeFromFlags({})).toThrow(/nothing to change/);
```

**Change 29:** `tests/ui-commands.test.ts`
Identifier: the block that starts near line 56 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts

  it('refuses unknown fields', () => {
    expect(() => sceneArgv('d', 'intro', { voice: 'x' })).toThrow(/scene: .*Unrecognized key/);
    expect(() => sceneArgv('d', 'intro', { clear: ['voice'] })).toThrow(/clear\.0/);
  });
});
```
Replace with:
```ts

  it('refuses unknown fields', () => {
    expect(() => sceneArgv('d', 'intro', { speed: 'x' })).toThrow(/scene: .*Unrecognized key/);
    expect(() => sceneArgv('d', 'intro', { clear: ['speed'] })).toThrow(/clear\.0/);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/scene-voice.test.ts tests/synthesize.test.ts tests/scene-edit.test.ts tests/ui-commands.test.ts tests/collector.test.ts` ends with `Tests  36 passed (36)`.

---

## Prompt 2: the pipeline status

**Context:** `StageDef.alwaysRun` (the synthesize stage sets it when `redoAudio` is given), `pipelineStatus` and `CHANGE_REASONS` in the orchestrator, and `src/stages/status.ts` with `statusStage`, `firstStale` and `formatStatus`.
**Target Files:** `src/pipeline/orchestrator.ts`, `src/pipeline/real-stages.ts`, `src/stages/status.ts` (new), `tests/pipeline-orchestrator.test.ts`

**Change 1:** `src/pipeline/orchestrator.ts`
Identifier: the block that starts near line 12 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  before?(): void;
  run(): Promise<void> | void;
}

```
Replace with:
```ts
  before?(): void;
  run(): Promise<void> | void;
  // runs even when its inputs did not change (for example when audio of some scenes is to be made again)
  alwaysRun?: boolean;
}

```

**Change 2:** `src/pipeline/orchestrator.ts`
Identifier: the block that starts near line 40 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts

    const key = combineHashes(stage.inputs());
    const forced = opts.force === true || (opts.from !== undefined && stage.name === opts.from);
    const outputsExist = stage.outputs().every((file) => fs.existsSync(file));

```
Replace with:
```ts

    const key = combineHashes(stage.inputs());
    const forced = opts.force === true || stage.alwaysRun === true || (opts.from !== undefined && stage.name === opts.from);
    const outputsExist = stage.outputs().every((file) => fs.existsSync(file));

```

**Change 3:** `src/pipeline/orchestrator.ts`
Identifier: the block that starts near line 65 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

export function formatRunReport(rows: RunRow[]): string {
  return rows.map((r) => `${r.stage.padEnd(10)} ${r.status.padEnd(7)} ${r.reason}`).join('\n');
```
Replace with:
```ts
}

export type StageState = 'done' | 'stale' | 'not-run';

export interface StageStatus {
  stage: StageName;
  state: StageState;
  reason: string;
}

// What makes a stage out of date, in words; the inputs themselves are hashes.
export const CHANGE_REASONS: Record<StageName, string> = {
  collect: 'the spec changed',
  synthesize: 'the narration, the spoken text or the speech settings changed',
  record: 'the spec, the audio lengths or the video settings changed',
  captions: 'the timing or the caption settings changed',
  audio: 'the timing or the audio changed',
  render: 'the video, the audio or the captions changed',
};

// Whether each stage is up to date, without running anything. A stage is done when its inputs match
// what it last ran with (for one of the variants: draft or not, mock speech or not) and its outputs exist.
// Every stage after one that is not done is out of date too, because it waits for that stage.
export function pipelineStatus(variants: { note: string | null; stages: StageDef[] }[], dir: string): StageStatus[] {
  const manifest = readManifest(dir);
  const out: StageStatus[] = [];
  let blocker: StageName | null = null;
  for (const name of STAGE_NAMES) {
    if (manifest[name] === undefined) {
      out.push({ stage: name, state: 'not-run', reason: 'never run' });
      blocker ??= name;
      continue;
    }
    if (blocker !== null) {
      out.push({ stage: name, state: 'stale', reason: `waits for ${blocker}` });
      continue;
    }
    let done: string | null = null;
    let inputMissing = false;
    let outputMissing = false;
    for (const variant of variants) {
      const stage = variant.stages.find((s) => s.name === name);
      if (stage === undefined) continue;
      let key: string;
      try {
        key = combineHashes(stage.inputs());
      } catch {
        inputMissing = true;
        continue;
      }
      if (key !== manifest[name]) continue;
      if (!stage.outputs().every((file) => fs.existsSync(file))) {
        outputMissing = true;
        continue;
      }
      done = variant.note === null ? 'up to date' : `up to date (${variant.note})`;
      break;
    }
    if (done !== null) {
      out.push({ stage: name, state: 'done', reason: done });
      continue;
    }
    const reason = outputMissing ? 'its output is missing' : inputMissing ? 'an input file is missing' : CHANGE_REASONS[name];
    out.push({ stage: name, state: 'stale', reason });
    blocker = name;
  }
  return out;
}

export function formatRunReport(rows: RunRow[]): string {
  return rows.map((r) => `${r.stage.padEnd(10)} ${r.status.padEnd(7)} ${r.reason}`).join('\n');
```

**Change 4:** `src/pipeline/real-stages.ts`
Identifier: the block that starts near line 20 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  draft?: boolean;
  headed?: boolean;
  log?: (line: string) => void;
}
```
Replace with:
```ts
  draft?: boolean;
  headed?: boolean;
  redoAudio?: string[];
  log?: (line: string) => void;
}
```

**Change 5:** `src/pipeline/real-stages.ts`
Identifier: the block that starts near line 51 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      ],
      outputs: () => [file('durations.json')],
      before: () => {
        log(formatLint(lintDemo(demo, { root: o.root, config: c, textOnly: true })));
```
Replace with:
```ts
      ],
      outputs: () => [file('durations.json')],
      alwaysRun: (o.redoAudio ?? []).length > 0,
      before: () => {
        log(formatLint(lintDemo(demo, { root: o.root, config: c, textOnly: true })));
```

**Change 6:** `src/pipeline/real-stages.ts`
Identifier: the block that starts near line 59 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
          config: c,
          provider: o.mock ? new MockProvider() : undefined,
        });
        log(formatSynthesizeTable(rows));
```
Replace with:
```ts
          config: c,
          provider: o.mock ? new MockProvider() : undefined,
          redo: o.redoAudio,
        });
        log(formatSynthesizeTable(rows));
```

**Change 7:** `src/stages/status.ts`
Identifier: whole file
Instruction: create the file with exactly this content.
```ts
import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import { pipelineStatus, type StageStatus } from '../pipeline/orchestrator';
import { buildStages } from '../pipeline/real-stages';
import type { Config } from '../schemas/index';

export interface StatusOptions {
  root?: string;
  config?: Config;
}

// Which pipeline stages of a demo are up to date. Nothing is run; only files are read and hashed.
export function statusStage(demo: string, opts: StatusOptions = {}): StageStatus[] {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const variant = (note: string | null, draft: boolean, mock: boolean) => ({ note, stages: buildStages(demo, { root, config, draft, mock }) });
  return pipelineStatus(
    [variant(null, false, false), variant('quick draft', true, false), variant('mock speech', false, true), variant('quick draft, mock speech', true, true)],
    buildDir(demo, root),
  );
}

// The first stage that is not up to date, where pdg run would start.
export function firstStale(rows: StageStatus[]): StageStatus | null {
  return rows.find((r) => r.state !== 'done') ?? null;
}

export function formatStatus(demo: string, rows: StageStatus[]): string {
  const label = { done: 'done', stale: 'outdated', 'not-run': 'not run' } as const;
  const lines = rows.map((r) => `${r.stage.padEnd(10)} ${label[r.state].padEnd(8)} ${r.reason}`);
  const first = firstStale(rows);
  lines.push(
    first === null
      ? `${demo}: everything is up to date`
      : `next: pdg run ${demo} (runs ${first.stage} and the stages after it; --to <stage> stops earlier)`,
  );
  return lines.join('\n');
}
```

**Change 8:** `tests/pipeline-orchestrator.test.ts`
Identifier: the block that starts near line 4 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import * as path from 'node:path';
import {
  STAGE_NAMES,
  formatRunReport,
  runPipeline,
  type RunRow,
  type StageDef,
} from '../src/pipeline/orchestrator';
import { readManifest } from '../src/pipeline/manifest';
```
Replace with:
```ts
import * as path from 'node:path';
import {
  CHANGE_REASONS,
  STAGE_NAMES,
  formatRunReport,
  pipelineStatus,
  runPipeline,
  type RunRow,
  type StageDef,
  type StageStatus,
} from '../src/pipeline/orchestrator';
import { readManifest } from '../src/pipeline/manifest';
```

**Change 9:** `tests/pipeline-orchestrator.test.ts`
Identifier: the block that starts near line 89 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  });

  it('--force re-runs every selected stage', async () => {
    const t = setup();
```
Replace with:
```ts
  });

  it('a stage marked alwaysRun runs even when nothing changed', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const stages = t.stages.map((s) => (s.name === 'synthesize' ? { ...s, alwaysRun: true } : s));
    const rows = await runPipeline(stages, t.dir, { to: 'synthesize' });
    expect(rows.map((r) => `${r.stage}:${r.status}:${r.reason}`)).toEqual(['collect:skipped:inputs unchanged', 'synthesize:ran:forced']);
  });

  it('--force re-runs every selected stage', async () => {
    const t = setup();
```

**Change 10:** `tests/pipeline-orchestrator.test.ts`
Identifier: the block that starts near line 137 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect(lines[1]).toMatch(/^synthesize\s+skipped\s+inputs unchanged$/);
  });
});
```
Replace with:
```ts
    expect(lines[1]).toMatch(/^synthesize\s+skipped\s+inputs unchanged$/);
  });
});

describe('pipelineStatus', () => {
  const states = (rows: StageStatus[]): string[] => rows.map((r) => `${r.stage}:${r.state}`);

  it('says never run, then up to date, without running anything', async () => {
    const t = setup();
    expect(pipelineStatus([{ note: null, stages: t.stages }], t.dir).map((r) => r.state)).toEqual(STAGE_NAMES.map(() => 'not-run'));
    await runPipeline(t.stages, t.dir);
    t.log.length = 0;
    const rows = pipelineStatus([{ note: null, stages: t.stages }], t.dir);
    expect(rows.every((r) => r.state === 'done' && r.reason === 'up to date')).toBe(true);
    expect(t.log).toEqual([]);
  });

  it('marks a changed stage and every stage after it as out of date', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    t.inputs.synthesize = ['other voice'];
    const rows = pipelineStatus([{ note: null, stages: t.stages }], t.dir);
    expect(states(rows)).toEqual(['collect:done', 'synthesize:stale', 'record:stale', 'captions:stale', 'audio:stale', 'render:stale']);
    expect(rows[1].reason).toBe(CHANGE_REASONS.synthesize);
    expect(rows[2].reason).toBe('waits for synthesize');
  });

  it('accepts a stage that matches another variant, and names it', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    const other = t.stages.map((s) => (s.name === 'render' ? { ...s, inputs: () => ['final'] } : s));
    const rows = pipelineStatus([{ note: null, stages: other }, { note: 'quick draft', stages: t.stages }], t.dir);
    expect(rows[5]).toEqual({ stage: 'render', state: 'done', reason: 'up to date (quick draft)' });
  });

  it('a missing output or input file makes the stage out of date', async () => {
    const t = setup();
    await runPipeline(t.stages, t.dir);
    fs.rmSync(path.join(t.dir, 'audio.out'));
    expect(pipelineStatus([{ note: null, stages: t.stages }], t.dir)[4].reason).toBe('its output is missing');
    const broken = t.stages.map((s) => (s.name === 'record' ? { ...s, inputs: (): string[] => { throw new Error('gone'); } } : s));
    expect(pipelineStatus([{ note: null, stages: broken }], t.dir)[2]).toEqual({ stage: 'record', state: 'stale', reason: 'an input file is missing' });
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/pipeline-orchestrator.test.ts` ends with `Tests  16 passed (16)`.

---

## Prompt 3: pdg status, pdg run --redo-audio, pdg scene --voice

**Context:** The three command line changes.
**Target Files:** `src/cli.ts`

**Change 1:** `src/cli.ts`
Identifier: the block that starts near line 22 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { renderStage } from './stages/render';
import { formatSynthesizeTable, synthesizeStage } from './stages/synthesize';
import { formatOutline } from './ast/outline';
import {
```
Replace with:
```ts
import { renderStage } from './stages/render';
import { formatSynthesizeTable, synthesizeStage } from './stages/synthesize';
import { formatStatus, statusStage } from './stages/status';
import { formatOutline } from './ast/outline';
import {
```

**Change 2:** `src/cli.ts`
Identifier: the block that starts near line 75 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  .option('--draft', 'render a quick low-resolution preview')
  .option('--headed', 'show the browser while recording')
  .option('--narrate', 'write narration for scenes with an ai option first (pdg narrate), then run the pipeline')
  .action(
```
Replace with:
```ts
  .option('--draft', 'render a quick low-resolution preview')
  .option('--headed', 'show the browser while recording')
  .option('--redo-audio <ids>', 'synthesize the audio of these scenes again even if nothing changed, comma separated')
  .option('--narrate', 'write narration for scenes with an ai option first (pdg narrate), then run the pipeline')
  .action(
```

**Change 3:** `src/cli.ts`
Identifier: the block that starts near line 86 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        draft?: boolean;
        headed?: boolean;
        narrate?: boolean;
      },
```
Replace with:
```ts
        draft?: boolean;
        headed?: boolean;
        redoAudio?: string;
        narrate?: boolean;
      },
```

**Change 4:** `src/cli.ts`
Identifier: the block that starts near line 115 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        draft: options.draft,
        headed: options.headed,
        log,
      });
```
Replace with:
```ts
        draft: options.draft,
        headed: options.headed,
        redoAudio: options.redoAudio === undefined ? undefined : options.redoAudio.split(',').map((s) => s.trim()).filter((s) => s !== ''),
        log,
      });
```

**Change 5:** `src/cli.ts`
Identifier: the block that starts near line 121 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      log(formatRunReport(rows));
    },
  );

program
  .command('lint <demo>')
```
Replace with:
```ts
      log(formatRunReport(rows));
    },
  );

program
  .command('status <demo>')
  .description('show which pipeline stages are up to date and which would run again, without running anything')
  .action((demo: string) => {
    const rows = statusStage(demo);
    setResult({ stages: rows });
    console.log(formatStatus(demo, rows));
  });

program
  .command('lint <demo>')
```

**Change 6:** `src/cli.ts`
Identifier: the block that starts near line 601 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
program
  .command('scene <demo> <id>')
  .description('change or remove one scene marker in the spec (narration, caption, spoken text, pauses, ai hint, id)')
  .option('--narration <text>', 'new narration (also the caption unless --caption is set)')
  .option('--silent', 'remove the narration (a silent scene)')
  .option('--caption <text>', 'on-screen text when it should differ from the narration')
  .option('--tts <text>', 'text sent to the speech engine')
  .option('--pad-ms <n>', 'pause after the narration ends, in ms')
  .option('--offset-ms <n>', 'delay before the narration starts, in ms')
  .option('--ai <text>', 'hint for the AI steps')
  .option('--clear <options>', 'remove these options, comma separated: caption, tts, padMs, offsetMs, ai')
  .option('--rename <id>', 'new scene id')
  .option('--remove', 'remove the marker (its statements join the scene before it)')
```
Replace with:
```ts
program
  .command('scene <demo> <id>')
  .description('change or remove one scene marker in the spec (narration, caption, spoken text, voice, pauses, ai hint, id)')
  .option('--narration <text>', 'new narration (also the caption unless --caption is set)')
  .option('--silent', 'remove the narration (a silent scene)')
  .option('--caption <text>', 'on-screen text when it should differ from the narration')
  .option('--tts <text>', 'text sent to the speech engine')
  .option('--voice <name>', 'a voice for this scene only (default: tts.voice)')
  .option('--pad-ms <n>', 'pause after the narration ends, in ms')
  .option('--offset-ms <n>', 'delay before the narration starts, in ms')
  .option('--ai <text>', 'hint for the AI steps')
  .option('--clear <options>', 'remove these options, comma separated: caption, tts, voice, padMs, offsetMs, ai')
  .option('--rename <id>', 'new scene id')
  .option('--remove', 'remove the marker (its statements join the scene before it)')
```

**Change 7:** `src/cli.ts`
Identifier: the block that starts near line 622 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
        caption?: string;
        tts?: string;
        padMs?: string;
        offsetMs?: string;
```
Replace with:
```ts
        caption?: string;
        tts?: string;
        voice?: string;
        padMs?: string;
        offsetMs?: string;
```

**Verify:** `npx tsc --noEmit` prints nothing. `node bin/pdg.js status sample-site | head -1` prints `collect    not run  never run` (or `done` / `outdated` if you ran sample-site before). `node bin/pdg.js run --help | grep -c redo-audio` prints `1`. `node bin/pdg.js scene --help | grep -c -- --voice` prints `1`.

---

## Prompt 4: the status route

**Context:** `GET /api/demos/<demo>/status` answers `{ stages }`.
**Target Files:** `src/ui/data.ts`, `src/ui/server.ts`, `tests/ui-server.test.ts`

**Change 1:** `src/ui/data.ts`
Identifier: the block that starts near line 16 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { maskSecrets } from '../stages/config-show';
import { previewData } from '../stages/preview';
import { specFile } from '../project';
import { HttpError } from './http';
```
Replace with:
```ts
import { maskSecrets } from '../stages/config-show';
import { previewData } from '../stages/preview';
import { statusStage } from '../stages/status';
import type { StageStatus } from '../pipeline/orchestrator';
import { specFile } from '../project';
import { HttpError } from './http';
```

**Change 2:** `src/ui/data.ts`
Identifier: the block that starts near line 132 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
}

export function previewOf(root: string, demo: string): PreviewData | null {
  assertDemo(root, demo);
```
Replace with:
```ts
}

export function statusOf(root: string, demo: string): StageStatus[] {
  const file = assertDemo(root, demo);
  if (!fs.existsSync(file)) throw new HttpError(404, `demos/${demo}/${demo}.spec.ts not found`);
  try {
    return statusStage(demo, { root });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

export function previewOf(root: string, demo: string): PreviewData | null {
  assertDemo(root, demo);
```

**Change 3:** `src/ui/server.ts`
Identifier: the block that starts near line 11 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { chatSystemPrompt, createChatTools } from './chat-runner';
import { jobRequest, sceneArgv } from './commands';
import { configData, demoDetail, listDemos, previewOf, saveConfig, saveSpec, assertDemo } from './data';
import { HttpError, insideDir, openEvents, readJsonBody, sendJson, serveFile } from './http';
import { BusyError, JobRunner, runCli, type CliOptions, type JobInfo } from './jobs';
```
Replace with:
```ts
import { chatSystemPrompt, createChatTools } from './chat-runner';
import { jobRequest, sceneArgv } from './commands';
import { configData, demoDetail, listDemos, previewOf, saveConfig, saveSpec, statusOf, assertDemo } from './data';
import { HttpError, insideDir, openEvents, readJsonBody, sendJson, serveFile } from './http';
import { BusyError, JobRunner, runCli, type CliOptions, type JobInfo } from './jobs';
```

**Change 4:** `src/ui/server.ts`
Identifier: the block that starts near line 120 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    ],
    ['GET', /^\/api\/demos\/([^/]+)\/preview$/, (_q, res, p) => sendJson(res, 200, { preview: previewOf(opts.root, p[0]) })],
    [
      'GET',
```
Replace with:
```ts
    ],
    ['GET', /^\/api\/demos\/([^/]+)\/preview$/, (_q, res, p) => sendJson(res, 200, { preview: previewOf(opts.root, p[0]) })],
    ['GET', /^\/api\/demos\/([^/]+)\/status$/, (_q, res, p) => sendJson(res, 200, { stages: statusOf(opts.root, p[0]) })],
    [
      'GET',
```

**Change 5:** `tests/ui-server.test.ts`
Identifier: the block that starts near line 148 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  });
});
```
Replace with:
```ts
  });
});

describe('GET /api/demos/<demo>/status', () => {
  it('says which stages would run, without running anything', async () => {
    const res = await request('GET', '/api/demos/demo-a/status');
    expect(res.status).toBe(200);
    expect(res.json().stages.map((s: { stage: string; state: string }) => `${s.stage}:${s.state}`)).toEqual([
      'collect:not-run',
      'synthesize:not-run',
      'record:not-run',
      'captions:not-run',
      'audio:not-run',
      'render:not-run',
    ]);
    expect((await request('GET', '/api/demos/nope/status')).status).toBe(404);
  });
});
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ui-server.test.ts` ends with `Tests  9 passed (9)`.

---

## Prompt 5: chat tools for stages and voices

**Context:** Three new tools and `from`/`to` for `run_demo`; `regenerate_audio` waits for approval; the system prompt names the voice and the pipeline status; four new tool check requests.
**Target Files:** `src/ai/chat-tools.ts`, `src/ui/chat-runner.ts`, `src/stages/tool-check.ts`, `tests/ai-tool-check.test.ts`, `tests/ui-chat.test.ts`

**Change 1:** `src/ai/chat-tools.ts`
Identifier: the block that starts near line 5 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts

const scene = { type: 'string', description: 'the scene id, as listed in the demo (kebab-case)' };

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDefinition {
```
Replace with:
```ts

const scene = { type: 'string', description: 'the scene id, as listed in the demo (kebab-case)' };
const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'];

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDefinition {
```

**Change 2:** `src/ai/chat-tools.ts`
Identifier: the block that starts near line 61 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  tool(
    'run_demo',
    'Render the video of the demo.',
    { draft: { type: 'boolean', description: 'true for a quick low-resolution draft, false for the final video' } },
    ['draft'],
  ),
];
```
Replace with:
```ts
  tool(
    'run_demo',
    'Run the pipeline that makes the video: collect, synthesize (speech), record, captions, audio, render. Stages that are up to date are skipped. Give "to" to stop early.',
    {
      draft: { type: 'boolean', description: 'true for a quick low-resolution draft, false for the final video' },
      from: { type: 'string', enum: STAGES, description: 'run this stage again even if it is up to date, and the stages after it' },
      to: { type: 'string', enum: STAGES, description: 'stop after this stage' },
    },
    ['draft'],
  ),
  tool('pipeline_status', 'Show which stages of the pipeline are up to date and which are out of date, and why. Runs nothing.', {}, []),
  tool(
    'set_voice',
    'Change the speech voice, for one scene or for the whole demo. Only the setting changes; the audio is made again later.',
    {
      voice: { type: 'string', description: 'the voice name of the speech server, for example af_heart; "default" removes the voice of a scene' },
      scene: { type: 'string', description: 'the scene id for a voice of that scene only; omit to change the voice of the whole demo' },
    },
    ['voice'],
  ),
  tool(
    'regenerate_audio',
    'Make the speech audio again without recording or rendering the video: every scene whose text or voice changed, and the given scene even if nothing changed.',
    { scene: { type: 'string', description: 'a scene whose audio is made again even if nothing changed; omit for only the changed scenes' } },
    [],
  ),
];
```

**Change 3:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 4 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
import { outlineSource } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { specFile } from '../project';
import type { Config } from '../schemas/index';
import { jobRequest, sceneArgv } from './commands';
import { BusyError, runCli, type CliOptions, type JobInfo, type JobRunner } from './jobs';
```
Replace with:
```ts
import { outlineSource } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { demoConfigFile, loadConfig, readConfigFile, writeConfigFile } from '../config-loader';
import { STAGE_NAMES } from '../pipeline/orchestrator';
import { specFile } from '../project';
import type { Config } from '../schemas/index';
import { formatStatus, statusStage } from '../stages/status';
import { jobRequest, sceneArgv } from './commands';
import { BusyError, runCli, type CliOptions, type JobInfo, type JobRunner } from './jobs';
```

**Change 4:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 12 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
// and the slow tools (narrate, author, run) as jobs, so they show in the Run tab and can be cancelled.

export const APPROVAL_TOOLS = new Set(['reauthor_scene', 'add_scene', 'run_demo']);

export interface ChatRunnerOptions {
```
Replace with:
```ts
// and the slow tools (narrate, author, run) as jobs, so they show in the Run tab and can be cancelled.

export const APPROVAL_TOOLS = new Set(['reauthor_scene', 'add_scene', 'run_demo', 'regenerate_audio']);

export interface ChatRunnerOptions {
```

**Change 5:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
const Scene = z.string().min(1);
const Text = z.string().trim().min(1);
const ARGS: Record<string, z.ZodType> = {
  list_scenes: z.object({}),
```
Replace with:
```ts
const Scene = z.string().min(1);
const Text = z.string().trim().min(1);
const Stage = z.enum(STAGE_NAMES);
const ARGS: Record<string, z.ZodType> = {
  list_scenes: z.object({}),
```

**Change 6:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 35 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  add_scene: z.object({ goal: Text, after: Scene.optional() }),
  remove_scene: z.object({ scene: Scene }),
  run_demo: z.object({ draft: z.boolean() }),
};

```
Replace with:
```ts
  add_scene: z.object({ goal: Text, after: Scene.optional() }),
  remove_scene: z.object({ scene: Scene }),
  run_demo: z.object({ draft: z.boolean(), from: Stage.optional(), to: Stage.optional() }),
  pipeline_status: z.object({}),
  set_voice: z.object({ voice: Text, scene: Scene.optional() }),
  regenerate_audio: z.object({ scene: Scene.optional() }),
};

```

**Change 7:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 62 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  if (f.caption !== undefined) parts.push(`caption ${JSON.stringify(f.caption)}`);
  if (f.tts !== undefined) parts.push(`spoken as ${JSON.stringify(f.tts)}`);
  if (f.padMs !== undefined) parts.push(`pause ${f.padMs} ms`);
  if (f.offsetMs !== undefined) parts.push(`starts ${f.offsetMs} ms late`);
```
Replace with:
```ts
  if (f.caption !== undefined) parts.push(`caption ${JSON.stringify(f.caption)}`);
  if (f.tts !== undefined) parts.push(`spoken as ${JSON.stringify(f.tts)}`);
  if (f.voice !== undefined) parts.push(`voice ${f.voice}`);
  if (f.padMs !== undefined) parts.push(`pause ${f.padMs} ms`);
  if (f.offsetMs !== undefined) parts.push(`starts ${f.offsetMs} ms late`);
```

**Change 8:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 80 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  lines.push(
    'Use the tools to look at the demo and to change it. Use the scene ids exactly as listed.',
    'reauthor_scene, add_scene and run_demo take minutes; the user approves them before they run.',
    'After a change, tell the user in one or two sentences what changed. When a request is unclear, ask instead of guessing.',
  );
  let scenes: string[];
```
Replace with:
```ts
  lines.push(
    'Use the tools to look at the demo and to change it. Use the scene ids exactly as listed.',
    'reauthor_scene, add_scene, run_demo and regenerate_audio take minutes; the user approves them before they run.',
    'After a change, tell the user in one or two sentences what changed and which stages are now out of date. Do not run the pipeline unless the user asks for it. When a request is unclear, ask instead of guessing.',
    `The voice of the demo is ${config.tts.voice}; a scene can have its own voice.`,
  );
  let scenes: string[];
```

**Change 9:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 91 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  }
  lines.push('The demo has these scenes, in order:', ...scenes);
  return lines.join('\n');
}
```
Replace with:
```ts
  }
  lines.push('The demo has these scenes, in order:', ...scenes);
  try {
    const stages = statusStage(demo, { root, config });
    lines.push(`Pipeline: ${stages.map((s) => `${s.stage} ${s.state === 'done' ? 'up to date' : s.state === 'stale' ? 'out of date' : 'not run'}`).join(', ')}.`);
  } catch {
    // no status line when the build files cannot be read
  }
  return lines.join('\n');
}
```

**Change 10:** `src/ui/chat-runner.ts`
Identifier: the block that starts near line 188 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
          );
        case 'run_demo':
          return job('run', { draft: a.draft, headed: opts.headed }, log);
        default:
          throw new Error(`unknown tool "${call.name}"`);
```
Replace with:
```ts
          );
        case 'run_demo':
          return job('run', { draft: a.draft, from: a.from, to: a.to, headed: opts.headed }, log);
        case 'pipeline_status':
          return formatStatus(opts.demo, statusStage(opts.demo, { root: opts.root }));
        case 'set_voice': {
          if (a.scene !== undefined) {
            return edit(a.scene, a.voice === 'default' ? { clear: ['voice'] } : { voice: a.voice });
          }
          const file = demoConfigFile(opts.demo, opts.root);
          const settings = readConfigFile(file);
          const tts = typeof settings.tts === 'object' && settings.tts !== null ? (settings.tts as Record<string, unknown>) : {};
          const { voice: _old, ...rest } = tts;
          const nextTts = a.voice === 'default' ? rest : { ...rest, voice: a.voice };
          const next: Record<string, unknown> = { ...settings, tts: nextTts };
          if (Object.keys(nextTts).length === 0) delete next.tts;
          writeConfigFile(file, 'demo', next);
          return `Done. The voice of the demo is now ${loadConfig(opts.root, opts.demo).tts.voice} (demos/${opts.demo}/demo.config.json). Scenes with their own voice keep it. The audio is made again by regenerate_audio or run_demo.`;
        }
        case 'regenerate_audio':
          if (a.scene !== undefined) sceneOf(a.scene);
          return job('run', { to: 'synthesize', redoAudio: a.scene === undefined ? undefined : [a.scene] }, log);
        default:
          throw new Error(`unknown tool "${call.name}"`);
```

**Change 11:** `src/stages/tool-check.ts`
Identifier: the block that starts near line 41 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  { id: 'look', request: 'What does the export scene say right now?', tool: 'show_scene', checks: { scene: is('export') } },
  { id: 'remove', request: 'Remove the wrap-up scene.', tool: 'remove_scene', checks: { scene: is('wrap-up') } },
];

```
Replace with:
```ts
  { id: 'look', request: 'What does the export scene say right now?', tool: 'show_scene', checks: { scene: is('export') } },
  { id: 'remove', request: 'Remove the wrap-up scene.', tool: 'remove_scene', checks: { scene: is('wrap-up') } },
  { id: 'status', request: 'Which parts of the video are out of date right now?', tool: 'pipeline_status', checks: {} },
  { id: 'voice-scene', request: 'Use the voice bf_emma for the intro scene only.', tool: 'set_voice', checks: { scene: is('intro'), voice: is('bf_emma') } },
  { id: 'voice-all', request: 'Switch the whole demo to the voice am_adam.', tool: 'set_voice', checks: { voice: is('am_adam'), scene: is(undefined) } },
  { id: 'audio', request: "Make the audio of the export scene again, but don't render the video yet.", tool: 'regenerate_audio', checks: { scene: is('export') } },
];

```

**Change 12:** `tests/ai-tool-check.test.ts`
Identifier: the block that starts near line 22 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  look: { name: 'show_scene', args: { scene: 'export' } },
  remove: { name: 'remove_scene', args: { scene: 'wrap-up' } },
};

```
Replace with:
```ts
  look: { name: 'show_scene', args: { scene: 'export' } },
  remove: { name: 'remove_scene', args: { scene: 'wrap-up' } },
  status: { name: 'pipeline_status', args: {} },
  'voice-scene': { name: 'set_voice', args: { scene: 'intro', voice: 'bf_emma' } },
  'voice-all': { name: 'set_voice', args: { voice: 'am_adam' } },
  audio: { name: 'regenerate_audio', args: { scene: 'export' } },
};

```

**Change 13:** `tests/ai-tool-check.test.ts`
Identifier: the block that starts near line 75 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    );
    const result = await toolCheck({ root, config: resolveConfig({}), client, runs: 2 });
    expect(result.total).toBe(20);
    expect(result.passed).toBe(18);
    expect(client.requests[0].tools).toBe(CHAT_TOOLS);
    expect(client.requests[0].messages[0].content).toContain('- countries: (silent)');
    expect(JSON.parse(fs.readFileSync(result.reportFile!, 'utf8')).passed).toBe(18);
    const text = formatToolCheck(result);
    expect(text).toContain('passed:   18 of 20 (2 runs of 10 requests)');
    expect(text).toContain('remove (run 1): no-tool: the model answered without calling a tool: "I removed it."');
  });
```
Replace with:
```ts
    );
    const result = await toolCheck({ root, config: resolveConfig({}), client, runs: 2 });
    expect(result.total).toBe(28);
    expect(result.passed).toBe(26);
    expect(client.requests[0].tools).toBe(CHAT_TOOLS);
    expect(client.requests[0].messages[0].content).toContain('- countries: (silent)');
    expect(JSON.parse(fs.readFileSync(result.reportFile!, 'utf8')).passed).toBe(26);
    const text = formatToolCheck(result);
    expect(text).toContain('passed:   26 of 28 (2 runs of 14 requests)');
    expect(text).toContain('remove (run 1): no-tool: the model answered without calling a tool: "I removed it."');
  });
```

**Change 14:** `tests/ai-tool-check.test.ts`
Identifier: the block that starts near line 144 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('passed:   10 of 10');
    expect(bodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(fs.existsSync(path.join(root, '.build', 'tool-check-narration-off.json'))).toBe(true);
```
Replace with:
```ts
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('passed:   14 of 14');
    expect(bodies[0].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(fs.existsSync(path.join(root, '.build', 'tool-check-narration-off.json'))).toBe(true);
```

**Change 15:** `tests/ui-chat.test.ts`
Identifier: the block that starts near line 106 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  });

  it('checks the arguments of a call', () => {
    expect(parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro","padMs":"800"}' })).toEqual({ scene: 'intro', padMs: 800 });
    expect(() => parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro"}' })).toThrow('set_pause: padMs:');
    expect(() => parseToolArguments({ id: 'c', name: 'fly', arguments: '{}' })).toThrow('unknown tool "fly"');
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{draft' })).toThrow('are not JSON');
  });
```
Replace with:
```ts
  });

  it('sets a voice for one scene or for the demo, and shows the pipeline status', async () => {
    const run = (name: string, args: unknown) => tools().run({ id: 'c', name, arguments: JSON.stringify(args) }, () => undefined);
    expect(await run('set_voice', { scene: 'intro', voice: 'bf_emma' })).toContain('voice bf_emma');
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).toContain("voice: 'bf_emma'");
    expect(await run('set_voice', { voice: 'am_adam' })).toContain('The voice of the demo is now am_adam');
    const configFile = path.join(root, 'demos', 'demo-a', 'demo.config.json');
    expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).tts).toEqual({ voice: 'am_adam' });
    await run('set_voice', { voice: 'default' });
    expect(JSON.parse(fs.readFileSync(configFile, 'utf8')).tts).toBeUndefined();
    await run('set_voice', { scene: 'intro', voice: 'default' });
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'utf8')).not.toContain('voice:');
    expect((await run('pipeline_status', {})).split('\n')[0]).toBe('collect    not run  never run');
    expect(chatSystemPrompt(root, 'demo-a', resolveConfig({}))).toContain('Pipeline: collect not run, synthesize not run');
  });

  it('checks the arguments of a call', () => {
    expect(parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro","padMs":"800"}' })).toEqual({ scene: 'intro', padMs: 800 });
    expect(() => parseToolArguments({ id: 'c', name: 'set_pause', arguments: '{"scene":"intro"}' })).toThrow('set_pause: padMs:');
    expect(() => parseToolArguments({ id: 'c', name: 'fly', arguments: '{}' })).toThrow('unknown tool "fly"');
    expect(parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{"draft":false,"to":"synthesize"}' })).toEqual({ draft: false, to: 'synthesize' });
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{"draft":false,"to":"voice"}' })).toThrow('run_demo: to:');
    expect(() => parseToolArguments({ id: 'c', name: 'run_demo', arguments: '{draft' })).toThrow('are not JSON');
  });
```

**Verify:** `npx tsc --noEmit` prints nothing. `npx vitest run tests/ai-tool-check.test.ts tests/ui-chat.test.ts` ends with `Tests  13 passed (13)`. `grep -c "^  tool(" src/ai/chat-tools.ts` prints `14`.

---

## Prompt 6: the interface

**Context:** The Voice field in the Scenes tab, the status table in the Run & preview tab, and the chat lines for the new tools.
**Target Files:** `ui/src/api.ts`, `ui/src/lib/format.ts`, `ui/src/lib/chat.ts`, `ui/src/components/ScenesTab.tsx`, `ui/src/components/RunTab.tsx`, `ui/src/styles.css`, `tests/ui-lib.test.ts`, `tests/ui-browser.test.ts`

**Change 1:** `ui/src/api.ts`
Identifier: the block that starts near line 25 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
```
Replace with:
```ts
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: number;
  offsetMs?: number;
```

**Change 2:** `ui/src/api.ts`
Identifier: the block that starts near line 86 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  video: string | null;
  syncOffsetMs: number;
}

```
Replace with:
```ts
  video: string | null;
  syncOffsetMs: number;
}

export interface StageStatus {
  stage: string;
  state: 'done' | 'stale' | 'not-run';
  reason: string;
}

```

**Change 3:** `ui/src/api.ts`
Identifier: the block that starts near line 152 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    call<{ result: unknown; detail: DemoDetail }>('POST', `/api/demos/${enc(demo)}/scenes/${enc(id)}`, change),
  preview: (demo: string) => call<{ preview: PreviewData | null }>('GET', `/api/demos/${enc(demo)}/preview`),
  fileUrl: (demo: string, file: string) => `/api/demos/${enc(demo)}/files/${file.split('/').map(enc).join('/')}`,
  schema: () => call<Record<string, unknown>>('GET', '/api/schema'),
```
Replace with:
```ts
    call<{ result: unknown; detail: DemoDetail }>('POST', `/api/demos/${enc(demo)}/scenes/${enc(id)}`, change),
  preview: (demo: string) => call<{ preview: PreviewData | null }>('GET', `/api/demos/${enc(demo)}/preview`),
  status: (demo: string) => call<{ stages: StageStatus[] }>('GET', `/api/demos/${enc(demo)}/status`),
  fileUrl: (demo: string, file: string) => `/api/demos/${enc(demo)}/files/${file.split('/').map(enc).join('/')}`,
  schema: () => call<Record<string, unknown>>('GET', '/api/schema'),
```

**Change 4:** `ui/src/lib/format.ts`
Identifier: the block that starts near line 27 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
// The scene fields that differ between the original and the edited version, in the shape POST /scenes expects.
export function sceneChange(
  before: { id: string; narration: string | null; caption?: string; tts?: string; padMs?: number; offsetMs?: number; ai?: string },
  after: { id: string; narration: string; caption: string; tts: string; padMs: string; offsetMs: string; ai: string },
): { change: Record<string, unknown>; error: string | null } {
  const change: Record<string, unknown> = {};
```
Replace with:
```ts
// The scene fields that differ between the original and the edited version, in the shape POST /scenes expects.
export function sceneChange(
  before: { id: string; narration: string | null; caption?: string; tts?: string; voice?: string; padMs?: number; offsetMs?: number; ai?: string },
  after: { id: string; narration: string; caption: string; tts: string; voice: string; padMs: string; offsetMs: string; ai: string },
): { change: Record<string, unknown>; error: string | null } {
  const change: Record<string, unknown> = {};
```

**Change 5:** `ui/src/lib/format.ts`
Identifier: the block that starts near line 39 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  if (narration === '' && before.narration !== null) change.silent = true;
  if (narration !== '' && narration !== before.narration) change.narration = narration;
  for (const key of ['caption', 'tts', 'ai'] as const) {
    const value = after[key].trim();
    if (value === '' && before[key] !== undefined) clear.push(key);
```
Replace with:
```ts
  if (narration === '' && before.narration !== null) change.silent = true;
  if (narration !== '' && narration !== before.narration) change.narration = narration;
  for (const key of ['caption', 'tts', 'voice', 'ai'] as const) {
    const value = after[key].trim();
    if (value === '' && before[key] !== undefined) clear.push(key);
```

**Change 6:** `ui/src/lib/chat.ts`
Identifier: the block that starts near line 86 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
      return `Remove the marker of scene ${str(a.scene)}`;
    case 'run_demo':
      return a.draft === true ? 'Render a quick draft video' : 'Render the final video';
    default:
      return `${call.name} ${call.arguments}`;
```
Replace with:
```ts
      return `Remove the marker of scene ${str(a.scene)}`;
    case 'run_demo':
      if (a.from !== undefined || a.to !== undefined) {
        return `Run the pipeline${a.from !== undefined ? ` from ${str(a.from)}` : ''}${a.to !== undefined ? ` up to ${str(a.to)}` : ''}${a.draft === true ? ' (quick draft)' : ''}`;
      }
      return a.draft === true ? 'Render a quick draft video' : 'Render the final video';
    case 'pipeline_status':
      return 'Check which stages are out of date';
    case 'set_voice':
      if (a.scene !== undefined) return a.voice === 'default' ? `Use the demo's voice again for scene ${str(a.scene)}` : `Use the voice ${str(a.voice)} for scene ${str(a.scene)}`;
      return a.voice === 'default' ? 'Use the default voice for the whole demo' : `Use the voice ${str(a.voice)} for the whole demo`;
    case 'regenerate_audio':
      return a.scene !== undefined ? `Make the audio again: scene ${str(a.scene)} and every changed scene` : 'Make the audio of the changed scenes again';
    default:
      return `${call.name} ${call.arguments}`;
```

**Change 7:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 9 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
  caption: string;
  tts: string;
  padMs: string;
  offsetMs: string;
```
Replace with:
```
  caption: string;
  tts: string;
  voice: string;
  padMs: string;
  offsetMs: string;
```

**Change 8:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 21 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
    caption: f?.caption ?? '',
    tts: f?.tts ?? '',
    padMs: f?.padMs === undefined ? '' : String(f.padMs),
    offsetMs: f?.offsetMs === undefined ? '' : String(f.offsetMs),
```
Replace with:
```
    caption: f?.caption ?? '',
    tts: f?.tts ?? '',
    voice: f?.voice ?? '',
    padMs: f?.padMs === undefined ? '' : String(f.padMs),
    offsetMs: f?.offsetMs === undefined ? '' : String(f.offsetMs),
```

**Change 9:** `ui/src/components/ScenesTab.tsx`
Identifier: the block that starts near line 88 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
          Spoken text <span class="muted">(tts)</span>
          <input {...field('tts')} />
        </label>
        <label>
```
Replace with:
```
          Spoken text <span class="muted">(tts)</span>
          <input {...field('tts')} />
        </label>
        <label>
          Voice <span class="muted">(when it differs)</span>
          <input {...field('voice')} />
        </label>
        <label>
```

**Change 10:** `ui/src/components/RunTab.tsx`
Identifier: the block that starts near line 1 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type PreviewData } from '../api';
import { showError, startJob, useApp } from '../store';

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'];

function Preview({ demo }: { demo: string }) {
```
Replace with:
```
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type PreviewData, type StageStatus } from '../api';
import { showError, startJob, useApp } from '../store';

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'];

const STATE_LABEL = { done: 'up to date', stale: 'out of date', 'not-run': 'not run' } as const;

// Which stages would run again; refreshed after every job and every change of the spec or the settings.
function Status({ demo, busy }: { demo: string; busy: boolean }) {
  const version = useApp((s) => s.previewVersion);
  const specHash = useApp((s) => s.detail?.fileHash);
  const configVersion = useApp((s) => s.configVersion);
  const [stages, setStages] = useState<StageStatus[] | null>(null);
  useEffect(() => {
    api.status(demo).then((r) => setStages(r.stages), showError);
  }, [demo, version, specHash, configVersion]);
  if (stages === null) return null;
  return (
    <section class="card">
      <h3>Pipeline</h3>
      <table class="status">
        <tbody>
          {stages.map((s) => (
            <tr key={s.stage} class={s.state}>
              <td>{s.stage}</td>
              <td>{STATE_LABEL[s.state]}</td>
              <td class="muted">{s.reason}</td>
              <td>
                {s.state !== 'done' && (
                  <button type="button" class="small" disabled={busy} onClick={() => void startJob('run', { demo, to: s.stage })}>
                    Run up to {s.stage}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Preview({ demo }: { demo: string }) {
```

**Change 11:** `ui/src/components/RunTab.tsx`
Identifier: the block that starts near line 150 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
        </div>
      </section>
      <Preview demo={demo} />
    </div>
```
Replace with:
```
        </div>
      </section>
      <Status demo={demo} busy={busy} />
      <Preview demo={demo} />
    </div>
```

**Change 12:** `ui/src/styles.css`
Identifier: the block that starts near line 108 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```
.preview td, .preview th { border: 1px solid var(--line); padding: 6px; vertical-align: top; text-align: left; }
.warnings { color: #a04000; }
```
Replace with:
```
.preview td, .preview th { border: 1px solid var(--line); padding: 6px; vertical-align: top; text-align: left; }
.warnings { color: #a04000; }
.status td { padding: 3px 10px 3px 0; }
.status tr.done td:nth-child(2) { color: var(--ok); }
.status tr.stale td:nth-child(2), .status tr.not-run td:nth-child(2) { color: var(--danger); }
```

**Change 13:** `tests/ui-lib.test.ts`
Identifier: the block that starts near line 72 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  it('sceneChange sends only what changed', () => {
    const before = { id: 'intro', narration: 'Hi.', caption: 'Hello', padMs: 300 };
    const same = { id: 'intro', narration: 'Hi.', caption: 'Hello', tts: '', padMs: '300', offsetMs: '', ai: '' };
    expect(sceneChange(before, same)).toEqual({ change: {}, error: null });
    expect(sceneChange(before, { ...same, narration: 'Hello there.', caption: '', padMs: '', ai: 'greet' })).toEqual({
```
Replace with:
```ts
  it('sceneChange sends only what changed', () => {
    const before = { id: 'intro', narration: 'Hi.', caption: 'Hello', padMs: 300 };
    const same = { id: 'intro', narration: 'Hi.', caption: 'Hello', tts: '', voice: '', padMs: '300', offsetMs: '', ai: '' };
    expect(sceneChange(before, same)).toEqual({ change: {}, error: null });
    expect(sceneChange(before, { ...same, narration: 'Hello there.', caption: '', padMs: '', ai: 'greet' })).toEqual({
```

**Change 14:** `tests/ui-lib.test.ts`
Identifier: the block that starts near line 81 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect(sceneChange(before, { ...same, id: 'Bad Id' }).error).toMatch(/kebab-case/);
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
  });
});
```
Replace with:
```ts
    expect(sceneChange(before, { ...same, id: 'Bad Id' }).error).toMatch(/kebab-case/);
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
    expect(sceneChange(before, { ...same, voice: 'bf_emma' }).change).toEqual({ voice: 'bf_emma' });
  });
});
```

**Change 15:** `tests/ui-lib.test.ts`
Identifier: the block that starts near line 97 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
    expect(describeCall({ name: 'reauthor_scene', arguments: '{"scene":"dates","goal":"pick May"}' })).toBe('Record scene dates again in the browser: pick May');
    expect(describeCall({ name: 'set_pause', arguments: 'not json' })).toBe('Set the pause after ? to ? ms');
  });

```
Replace with:
```ts
    expect(describeCall({ name: 'reauthor_scene', arguments: '{"scene":"dates","goal":"pick May"}' })).toBe('Record scene dates again in the browser: pick May');
    expect(describeCall({ name: 'set_pause', arguments: 'not json' })).toBe('Set the pause after ? to ? ms');
    expect(describeCall({ name: 'run_demo', arguments: '{"draft":false,"to":"synthesize"}' })).toBe('Run the pipeline up to synthesize');
    expect(describeCall({ name: 'set_voice', arguments: '{"voice":"bf_emma","scene":"intro"}' })).toBe('Use the voice bf_emma for scene intro');
    expect(describeCall({ name: 'regenerate_audio', arguments: '{}' })).toBe('Make the audio of the changed scenes again');
  });

```

**Change 16:** `tests/ui-browser.test.ts`
Identifier: the block that starts near line 100 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```ts
  });

  it('follows changes made outside the interface', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
```
Replace with:
```ts
  });

  it('shows which pipeline stages are out of date', async () => {
    await expect.poll(() => page.locator('table.status tr').count(), { timeout: 10000 }).toBe(6);
    expect(await page.locator('table.status tr').first().textContent()).toContain('collectnot runnever run');
    expect(await page.getByRole('button', { name: 'Run up to synthesize' }).count()).toBe(1);
  });

  it('follows changes made outside the interface', async () => {
    await page.getByRole('tab', { name: 'Scenes' }).click();
```

**Verify:** `(cd ui && npx tsc --noEmit)` prints nothing. `npm run ui:build` ends with a line that starts with `✓ built in`. `npx vitest run tests/ui-lib.test.ts tests/ui-browser.test.ts` ends with `Tests  18 passed (18)`.

---

## Prompt 7: documentation

**Context:** The `voice` option, working on the audio first, the new commands, and the interface and API changes.
**Target Files:** `docs/spec-reference.md`, `docs/workflow.md`, `docs/runbook.md`, `docs/ui.md`

**Change 1:** `docs/spec-reference.md`
Identifier: the block that starts near line 25 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| `options.caption` | On-screen text when it should differ from the narration. |
| `options.tts` | Text sent to the speech engine when the pronunciation differs, for example narration `Open GSC.` with `tts: 'Open G S C.'`. For all scenes use `pronunciations` in the config instead. |
| `options.padMs` | Pause after the narration ends (default: `padMs` from the config). |
| `options.offsetMs` | Delay before the narration starts, inside the scene (default 0). |
```
Replace with:
```markdown
| `options.caption` | On-screen text when it should differ from the narration. |
| `options.tts` | Text sent to the speech engine when the pronunciation differs, for example narration `Open GSC.` with `tts: 'Open G S C.'`. For all scenes use `pronunciations` in the config instead. |
| `options.voice` | A speech voice for this scene only, for example `'bf_emma'`. Without it the scene uses `tts.voice` from the config. Changing it makes only this scene's audio again. |
| `options.padMs` | Pause after the narration ends (default: `padMs` from the config). |
| `options.offsetMs` | Delay before the narration starts, inside the scene (default 0). |
```

**Change 2:** `docs/spec-reference.md`
Identifier: the block that starts near line 36 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
await demo.scene('caption', 'Spoken text.', { caption: 'Shown text' });
await demo.scene('say', 'Open GSC.', { tts: 'Open G S C.' });
await demo.scene('slow', 'Take your time.', { padMs: 1000, offsetMs: 500 });
await demo.scene('options-only', null, { padMs: 300 });                  // silent scene with options
```
Replace with:
```markdown
await demo.scene('caption', 'Spoken text.', { caption: 'Shown text' });
await demo.scene('say', 'Open GSC.', { tts: 'Open G S C.' });
await demo.scene('guest', 'And now a second voice.', { voice: 'bf_emma' });
await demo.scene('slow', 'Take your time.', { padMs: 1000, offsetMs: 500 });
await demo.scene('options-only', null, { padMs: 300 });                  // silent scene with options
```

**Change 3:** `docs/workflow.md`
Identifier: the block that starts near line 16 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
- Force a stage range: `--from collect --to synthesize`, or `--force`.

Settings: `pdg.config.json` (all demos) and `demos/my-demo/demo.config.json` (this demo only; objects are merged, arrays and values are replaced). Both files point to `pdg.config.schema.json`, so editors such as VS Code complete and check the settings. The log of every run is `.build/my-demo/pipeline.log`.
```
Replace with:
```markdown
- Force a stage range: `--from collect --to synthesize`, or `--force`.

Work on the audio without making the video every time:
- `node bin/pdg.js status my-demo` shows which stages are up to date and which would run again, and why, without running anything.
- `node bin/pdg.js run my-demo --to synthesize` makes the audio of the changed scenes and stops; listen to it in the Run & preview tab of `pdg ui`. Change the voice (`tts.voice` in the config, or `voice` of one scene: `node bin/pdg.js scene my-demo intro --voice bf_emma`) and run it again: only the audio of the affected scenes is made.
- `--redo-audio intro,outro` makes the audio of those scenes again even when nothing changed (the speech server may say it differently each time).
- When the audio is right, `node bin/pdg.js run my-demo` records and renders from there; the stages before are skipped.

Settings: `pdg.config.json` (all demos) and `demos/my-demo/demo.config.json` (this demo only; objects are merged, arrays and values are replaced). Both files point to `pdg.config.schema.json`, so editors such as VS Code complete and check the settings. The log of every run is `.build/my-demo/pipeline.log`.
```

**Change 4:** `docs/runbook.md`
Identifier: the block that starts near line 18 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| App under test changed | `node bin/pdg.js run <demo> --from record` |
| Re-run one stage range | `node bin/pdg.js run <demo> --from captions --to render` |
| Look for problems | `node bin/pdg.js lint <demo>` |
| Review page | `node bin/pdg.js preview <demo>`, open `.build/<demo>/preview.html` |
```
Replace with:
```markdown
| App under test changed | `node bin/pdg.js run <demo> --from record` |
| Re-run one stage range | `node bin/pdg.js run <demo> --from captions --to render` |
| What would run again, and why | `node bin/pdg.js status <demo>` |
| Audio only, then listen | `node bin/pdg.js run <demo> --to synthesize` (add `--redo-audio <ids>` to make given scenes again) |
| A voice for one scene | `node bin/pdg.js scene <demo> <id> --voice <name>` (`--clear voice` removes it) |
| Look for problems | `node bin/pdg.js lint <demo>` |
| Review page | `node bin/pdg.js preview <demo>`, open `.build/<demo>/preview.html` |
```

**Change 5:** `docs/ui.md`
Identifier: the block that starts near line 24 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
- **Middle, Run & preview:** `run` with its options, `lint`, and the preview of the last run: the video, the lint warnings and every scene with its audio; the time button jumps the video to the scene.
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right, Chat:** talk with the model about the open demo (`« Chat` opens it). It reads the scenes and changes narrations, captions and pauses by itself; recording a scene, adding a scene and rendering the video wait for **Run it** or **Don't**. A message written instead counts as Don't. Each tool call shows as one line (✓ done, ✗ failed or not run); click it for the result. While it works, **Stop** cancels the answer and the job it started. **Thinking** lets the model think first (slower; its reasoning is folded above the answer); **Show browser** opens the browser window when it records or renders. The chat is kept per demo in this browser (IndexedDB), so it is still there after a reload; **Export** saves it as a JSON file, **Import** replaces the chat of the open demo with such a file, **Clear** deletes it. Clearing the site data of the browser deletes the chats too.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.
```
Replace with:
```markdown

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, voice, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
- **Middle, Run & preview:** `run` with its options, `lint`, the pipeline status (each stage up to date, out of date or not run, and why, as `pdg status`; **Run up to <stage>** runs only as far as that stage, for example the audio), and the preview of the last run: the video, the lint warnings and every scene with its audio; the time button jumps the video to the scene.
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right, Chat:** talk with the model about the open demo (`« Chat` opens it). It reads the scenes and the pipeline status and changes narrations, captions, pauses and voices by itself; recording a scene, adding a scene, making audio and running the pipeline wait for **Run it** or **Don't**. After a change it says which stages are out of date instead of running them, so you can try audio first and render later. A message written instead counts as Don't. Each tool call shows as one line (✓ done, ✗ failed or not run); click it for the result. While it works, **Stop** cancels the answer and the job it started. **Thinking** lets the model think first (slower; its reasoning is folded above the answer); **Show browser** opens the browser window when it records or renders. The chat is kept per demo in this browser (IndexedDB), so it is still there after a reload; **Export** saves it as a JSON file, **Import** replaces the chat of the open demo with such a file, **Clear** deletes it. Clearing the site data of the browser deletes the chats too.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.
```

**Change 6:** `docs/ui.md`
Identifier: the block that starts near line 45 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| `GET /api/demos/<demo>` | | `{ name, file, text, fileHash, items, scenes, parseError }`: the spec text, its outline items (as `pdg outline --json`) and its scene markers `[{ id, line, editable, fields, reason }]` |
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
| `GET /api/demos/<demo>/files/<path>` | | a file of `.build/<demo>/` (video, audio, captions, logs); supports `Range` for seeking |
```
Replace with:
```markdown
| `GET /api/demos/<demo>` | | `{ name, file, text, fileHash, items, scenes, parseError }`: the spec text, its outline items (as `pdg outline --json`) and its scene markers `[{ id, line, editable, fields, reason }]` |
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, voice?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/demos/<demo>/status` | | `{ stages: [{ stage, state, reason }] }`: `state` is `done`, `stale` or `not-run`, as `pdg status`; nothing is run |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
| `GET /api/demos/<demo>/files/<path>` | | a file of `.build/<demo>/` (video, audio, captions, logs); supports `Range` for seeking |
```

**Change 7:** `docs/ui.md`
Identifier: the block that starts near line 70 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
|---|---|
| `new` | `url` |
| `run` | `from`, `to`, `force`, `mock`, `draft`, `headed`, `narrate` |
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
```
Replace with:
```markdown
|---|---|
| `new` | `url` |
| `run` | `from`, `to`, `force`, `mock`, `draft`, `headed`, `redoAudio` (list of scene ids), `narrate` |
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
```

**Change 8:** `docs/ui.md`
Identifier: the block that starts near line 110 of the original file
Instruction: find this block (it occurs exactly once) and replace it with the new block.
Find:
```markdown
| `end` | `{ state, pending, error }`: `state` is `done`, `needs-approval`, `cancelled` or `failed`; `pending` lists the calls `[{ id, name, arguments }]` that wait for approval |

How a turn runs: the server sends the history to the model, with a system prompt that names the product and lists the current scenes. When the model calls tools, the server runs them and sends the results back to the model, until the model answers in text (at most 8 rounds). Reads (`list_scenes`, `show_scene`) run in the server; `set_narration`, `set_caption`, `set_pause` and `remove_scene` run `pdg scene`; `rewrite_narration` and `write_caption` run `pdg narrate --regenerate <scene> --instruction ...` (with `--caption` for the caption) as a job.

`reauthor_scene` (`pdg author --replace <scene>`), `add_scene` (`pdg author --after <scene>` or `--append`) and `run_demo` (`pdg run`, with `--draft` when asked) take minutes and open a browser, so the turn ends with `needs-approval` instead. The client shows the pending calls and sends the same history again with `decisions`. Approved calls run as jobs, refused ones get the answer "Not run: the user declined this action.", and the model continues. A user message sent instead of a decision counts as a refusal. Jobs started by the chat show in `GET /api/jobs` like any other job; while another job runs, a tool that needs a job answers with an error that the model reads.

A tool that fails (unknown scene, bad arguments, a failed job) does not end the turn: the model gets the error as the tool result and can try again or ask. One chat answer runs at a time. `POST /api/chat/cancel`, or closing the connection, stops it; a tool call that was running gets the answer "Stopped: the user cancelled the chat.".
```
Replace with:
```markdown
| `end` | `{ state, pending, error }`: `state` is `done`, `needs-approval`, `cancelled` or `failed`; `pending` lists the calls `[{ id, name, arguments }]` that wait for approval |

How a turn runs: the server sends the history to the model, with a system prompt that names the product and lists the current scenes. When the model calls tools, the server runs them and sends the results back to the model, until the model answers in text (at most 8 rounds). Reads (`list_scenes`, `show_scene`, `pipeline_status`) run in the server; `set_narration`, `set_caption`, `set_pause`, `remove_scene` and `set_voice` with a scene run `pdg scene` (`set_voice` without a scene writes `tts.voice` into `demos/<demo>/demo.config.json`; the voice `default` removes the scene's voice or the demo's setting); `rewrite_narration` and `write_caption` run `pdg narrate --regenerate <scene> --instruction ...` (with `--caption` for the caption) as a job.

`reauthor_scene` (`pdg author --replace <scene>`), `add_scene` (`pdg author --after <scene>` or `--append`), `regenerate_audio` (`pdg run --to synthesize`, with `--redo-audio <scene>` when a scene is named) and `run_demo` (`pdg run`, with `--draft`, `--from` and `--to` when asked) take minutes, so the turn ends with `needs-approval` instead. The client shows the pending calls and sends the same history again with `decisions`. Approved calls run as jobs, refused ones get the answer "Not run: the user declined this action.", and the model continues. A user message sent instead of a decision counts as a refusal. Jobs started by the chat show in `GET /api/jobs` like any other job; while another job runs, a tool that needs a job answers with an error that the model reads.

A tool that fails (unknown scene, bad arguments, a failed job) does not end the turn: the model gets the error as the tool result and can try again or ask. One chat answer runs at a time. `POST /api/chat/cancel`, or closing the connection, stops it; a tool call that was running gets the answer "Stopped: the user cancelled the chat.".
```

**Verify:** `grep -c "options.voice" docs/spec-reference.md` prints `1`. `npm run check` shows no failed test and ends with `Tests  678 passed (678)`.

---

## Review gate (human)

1. Run the tool check again with your model, since there are four new requests: `node bin/pdg.js llm-check --tools --thinking off --runs 3`.
2. In the chat: "use the voice <name> for the intro", then "make the audio again". Approve it, listen in Run & preview, and check that the status shows record, captions, audio and render out of date. Then use **Run up to render** (or ask the chat to run the demo).
3. `node bin/pdg.js status <demo>` after a spec edit and after a quick draft: do the reasons make sense to you?
4. Re-author a scene in the chat: afterwards it should say which stages are out of date and not run them.
