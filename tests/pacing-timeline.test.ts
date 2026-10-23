import { describe, it, expect } from 'vitest';
import { computeHoldMs } from '../src/runtime/pacing';
import { TimelineBuilder } from '../src/runtime/timeline-builder';
import { TimelineFileSchema } from '../src/schemas/index';

describe('computeHoldMs', () => {
  it('holds for the remaining audio time plus padding', () => {
    expect(computeHoldMs({ offsetMs: 0, audioMs: 2000, padMs: 400, elapsedMs: 500 })).toBe(1900);
  });

  it('does not hold when the actions outlast the audio', () => {
    expect(computeHoldMs({ offsetMs: 0, audioMs: 2000, padMs: 400, elapsedMs: 5000 })).toBe(0);
  });

  it('counts the narration offset', () => {
    expect(computeHoldMs({ offsetMs: 250, audioMs: 1000, padMs: 100, elapsedMs: 0 })).toBe(1350);
  });
});

describe('TimelineBuilder', () => {
  const scene = (id: string, startMs: number) => ({
    id,
    startMs,
    narrationStartMs: null,
    audioMs: 0,
    caption: null,
    text: null,
  });

  it('builds a valid timeline with preRollMs from the first scene', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 300));
    b.close(900);
    b.open(scene('two', 900));
    b.close(1500);
    const file = b.toFile('demo-a', 'video.webm', { width: 1280, height: 800 });
    expect(file.preRollMs).toBe(300);
    expect(file.scenes.map((s) => s.endMs)).toEqual([900, 1500]);
    expect(TimelineFileSchema.safeParse(file).success).toBe(true);
  });

  it('leaves out a scene that was never closed', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 0));
    b.close(100);
    b.open(scene('two', 100));
    expect(b.toFile('d', 'video.webm', { width: 1, height: 1 }).scenes).toHaveLength(1);
  });

  it('rejects opening a second scene before closing the first', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 0));
    expect(() => b.open(scene('two', 1))).toThrow(/already open/);
  });

  it('never produces endMs before startMs', () => {
    const b = new TimelineBuilder();
    b.open(scene('one', 500));
    b.close(100);
    expect(b.toFile('d', 'video.webm', { width: 1, height: 1 }).scenes[0].endMs).toBe(500);
  });
});
