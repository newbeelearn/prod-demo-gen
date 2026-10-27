import { describe, it, expect } from 'vitest';
import { lintAudio, lintNarration, lintRecording } from '../src/lint';
import { sceneHash, speechText } from '../src/tts/scene-hash';
import { resolveConfig, type DurationsFile, type NarrationFile, type TimelineFile } from '../src/schemas/index';

const config = resolveConfig({});

function narrationOf(scenes: { id: string; narration: string | null; tts?: string | null }[]): NarrationFile {
  return {
    version: 1,
    demo: 'd',
    scenes: scenes.map((s, i) => ({
      id: s.id,
      order: i,
      narration: s.narration,
      caption: null,
      tts: s.tts ?? null,
      padMs: null,
      offsetMs: 0,
    })),
  };
}

function timelineOf(
  scenes: { id: string; startMs: number; endMs: number; narrationStartMs: number | null; audioMs: number }[],
): TimelineFile {
  return {
    version: 1,
    demo: 'd',
    video: 'video.webm',
    size: { width: 1280, height: 800 },
    preRollMs: 0,
    scenes: scenes.map((s) => ({ ...s, caption: null, text: null })),
  };
}

describe('lintNarration', () => {
  it('flags a narration that would take too long to speak', () => {
    const long = narrationOf([{ id: 'one', narration: 'word '.repeat(100) }]);
    const issues = lintNarration(long, config);
    expect(issues).toHaveLength(1);
    expect(issues[0].code).toBe('long-narration');
    expect(issues[0].message).toContain('27 s');
    expect(lintNarration(narrationOf([{ id: 'one', narration: 'Hello.' }]), config)).toEqual([]);
  });

  it('flags all-caps words unless they are in the pronunciation dictionary', () => {
    const n = narrationOf([{ id: 'one', narration: 'Open GSC now.' }]);
    const issues = lintNarration(n, config);
    expect(issues.map((i) => i.code)).toEqual(['acronym']);
    expect(issues[0].message).toContain('"GSC"');
    expect(lintNarration(n, resolveConfig({ pronunciations: { GSC: 'G S C' } }))).toEqual([]);
    expect(lintNarration(narrationOf([{ id: 'one', narration: 'Open URLs now.' }]), config)).toEqual([]);
  });

  it('checks the tts override instead of the narration text', () => {
    const n = narrationOf([{ id: 'one', narration: 'Open GSC.', tts: 'Open G S C.' }]);
    expect(lintNarration(n, config)).toEqual([]);
  });

  it('flags an email address', () => {
    const n = narrationOf([{ id: 'one', narration: 'Mail me at alice@example.com please.' }]);
    expect(lintNarration(n, config).map((i) => i.code)).toEqual(['pii']);
  });

  it('ignores silent scenes', () => {
    expect(lintNarration(narrationOf([{ id: 'one', narration: null }]), config)).toEqual([]);
  });
});

describe('lintAudio', () => {
  const n = narrationOf([{ id: 'one', narration: 'Hello there.' }]);
  const durations = (hash: string): DurationsFile => ({
    version: 1,
    tts: { baseURL: 'http://x/v1', model: 'kokoro', voice: 'af_heart', speed: 1 },
    scenes: { one: { file: 'audio/one.wav', durationMs: 1000, hash } },
  });

  it('reports missing, stale and fine audio', () => {
    expect(lintAudio(n, null, config).map((i) => i.code)).toEqual(['missing-audio']);
    const good = sceneHash(speechText('Hello there.', config), config);
    expect(lintAudio(n, durations(good), config)).toEqual([]);
    expect(lintAudio(n, durations('sha256:' + '0'.repeat(64)), config).map((i) => i.code)).toEqual(['stale-audio']);
  });
});

describe('lintRecording', () => {
  it('reports overruns, long tails and long silent scenes', () => {
    const t = timelineOf([
      { id: 'a', startMs: 0, endMs: 4000, narrationStartMs: 0, audioMs: 5000 },
      { id: 'b', startMs: 4000, endMs: 12000, narrationStartMs: 5000, audioMs: 1000 },
      { id: 'c', startMs: 12000, endMs: 25000, narrationStartMs: null, audioMs: 0 },
    ]);
    const issues = lintRecording(t, config);
    expect(issues.map((i) => [i.code, i.scene])).toEqual([
      ['overrun', 'a'],
      ['long-tail', 'b'],
      ['long-silent', 'c'],
    ]);
    expect(issues[0].message).toBe('audio ends 1000 ms after the scene ends');
  });
});
