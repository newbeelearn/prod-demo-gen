import { describe, it, expect } from 'vitest';
import { SceneCollector } from '../src/runtime/collector';
import { NarrationFileSchema } from '../src/schemas/index';

describe('SceneCollector', () => {
  it('stores scenes in order with defaults', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.');
    c.add('two', 'World.');
    const f = c.toFile();
    expect(f.demo).toBe('demo-a');
    expect(f.scenes.map((s) => [s.id, s.order])).toEqual([['one', 0], ['two', 1]]);
    expect(f.scenes[0]).toEqual({
      id: 'one', order: 0, narration: 'Hello.', caption: null, tts: null, padMs: null, offsetMs: 0,
    });
  });

  it('stores option overrides', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.', { caption: 'Hi', tts: 'Hell oh', padMs: 100, offsetMs: 250 });
    expect(c.toFile().scenes[0]).toMatchObject({ caption: 'Hi', tts: 'Hell oh', padMs: 100, offsetMs: 250 });
  });

  it('treats omitted narration as a silent scene', () => {
    const c = new SceneCollector('demo-a');
    c.add('quiet');
    c.add('quiet-two', null);
    expect(c.toFile().scenes.map((s) => s.narration)).toEqual([null, null]);
  });

  it('rejects an invalid id', () => {
    expect(() => new SceneCollector('d').add('Load_Data', 'x')).toThrow(/invalid id/);
  });

  it('accepts zoom false and rejects a zoom that is not true or false', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { zoom: false })).not.toThrow();
    expect(() => new SceneCollector('d').add('one', 'x', { zoom: 'no' as never })).toThrow(/zoom must be true or false/);
  });

  it('rejects a duplicate id', () => {
    const c = new SceneCollector('d');
    c.add('one', 'x');
    expect(() => c.add('one', 'y')).toThrow(/duplicate id/);
  });

  it('rejects empty narration', () => {
    expect(() => new SceneCollector('d').add('one', '  ')).toThrow(/narration must be non-empty/);
  });

  it('rejects an empty caption', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { caption: '' })).toThrow(/caption must be non-empty/);
  });

  it('rejects a negative padMs', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { padMs: -5 })).toThrow(/padMs must be a non-negative integer/);
  });

  it('rejects a non-integer offsetMs', () => {
    expect(() => new SceneCollector('d').add('one', 'x', { offsetMs: 1.5 })).toThrow(/offsetMs must be a non-negative integer/);
  });

  it('produces output that passes the narration schema', () => {
    const c = new SceneCollector('demo-a');
    c.add('one', 'Hello.');
    c.add('two');
    expect(NarrationFileSchema.safeParse(c.toFile()).success).toBe(true);
  });
});