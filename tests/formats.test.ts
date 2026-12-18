import { describe, it, expect } from 'vitest';
import { cropWindow, outputSize, parseAspect, recordViewport } from '../src/render/formats';
import { cameraFilter, planCamera } from '../src/render/camera';
import { frameLayout } from '../src/render/frame';
import { resolveConfig } from '../src/schemas/index';

const camera = { auto: false, zoom: 1.5, focusZoom: 2.2, transitionMs: 500, holdMs: 1500 };

describe('format sizes', () => {
  it('reads an aspect and refuses anything else', () => {
    expect(parseAspect('9:16')).toEqual({ a: 9, b: 16 });
    expect(() => parseAspect('9x16')).toThrow(/width:height/);
  });

  it('gives the picture the long side of the main video, or the width asked for', () => {
    const main = { width: 1280, height: 800 };
    expect(outputSize({ aspect: '9:16' }, main)).toEqual({ width: 720, height: 1280 });
    expect(outputSize({ aspect: '1:1' }, main)).toEqual({ width: 1280, height: 1280 });
    expect(outputSize({ aspect: '4:5' }, main)).toEqual({ width: 1024, height: 1280 });
    expect(outputSize({ aspect: '16:9' }, main)).toEqual({ width: 1280, height: 720 });
    expect(outputSize({ aspect: '9:16', width: 1080 }, main)).toEqual({ width: 1080, height: 1920 });
  });

  it('records a format in its viewport, or 960 px on the long side', () => {
    expect(recordViewport({ aspect: '9:16' })).toEqual({ width: 540, height: 960 });
    expect(recordViewport({ aspect: '16:9' })).toEqual({ width: 960, height: 540 });
    expect(recordViewport({ aspect: '9:16', viewport: { width: 390, height: 844 } })).toEqual({ width: 390, height: 844 });
  });

  it('cuts the largest part of the page in the shape', () => {
    expect(cropWindow({ width: 1280, height: 800 }, '9:16')).toEqual({ width: 450, height: 800 });
    expect(cropWindow({ width: 1280, height: 800 }, '1:1')).toEqual({ width: 800, height: 800 });
    expect(cropWindow({ width: 1280, height: 800 }, '21:9')).toEqual({ width: 1280, height: 548 });
  });

  it('checks the formats of the settings', () => {
    const ok = resolveConfig({ outputs: { formats: [{ name: 'vertical' }] } }).outputs.formats[0];
    expect(ok).toEqual({ name: 'vertical', aspect: '9:16', mode: 'reframe', fit: 'crop', mobile: false });
    expect(() => resolveConfig({ outputs: { formats: [{ name: 'demo' }] } })).toThrow(/cannot be called/);
    expect(() => resolveConfig({ outputs: { formats: [{ name: 'a' }, { name: 'a' }] } })).toThrow(/same name/);
    expect(() => resolveConfig({ outputs: { formats: [{ name: 'a', aspect: '9/16' }] } })).toThrow(/width:height/);
  });

  it('places a page of another shape in the frame', () => {
    const frame = resolveConfig({ frame: { style: 'plain', padding: 0 } }).frame;
    expect(frameLayout(frame, 720, 1280, { width: 1280, height: 800 }).content).toEqual({ x: 0, y: 415, width: 720, height: 450 });
  });
});

describe('a camera that follows the actions in a narrower shape', () => {
  const win = { width: 450, height: 800 };
  const base = { width: 1280, height: 800, camera, offsetMs: 0, totalMs: 10000, scenes: [] };
  const click = (atMs: number, x: number) => ({ atMs, kind: 'click' as const, scene: 'a', x, y: 400, box: null });

  it('starts at the first action and pans to a far one, without zoom', () => {
    const moves = planCamera({ ...base, actions: [click(2000, 100), click(2300, 150), click(5000, 1100)], window: win, follow: true });
    expect(moves).toEqual([{ startMs: 4500, endMs: 5000, from: { z: 1, cx: 225, cy: 400 }, to: { z: 1, cx: 1055, cy: 400 } }]);
  });

  it('holds a still picture where the only action is', () => {
    const moves = planCamera({ ...base, actions: [click(2000, 1200)], window: win, follow: true });
    expect(moves).toEqual([{ startMs: 0, endMs: 0, from: { z: 1, cx: 1055, cy: 400 }, to: { z: 1, cx: 1055, cy: 400 } }]);
    expect(cameraFilter(moves, 1280, 800, win)).toContain('crop=450:800');
  });

  it('cuts the middle when nothing moves', () => {
    expect(cameraFilter([], 1280, 800, win)).toBe('crop=450:800');
    expect(cameraFilter([], 1280, 800)).toBeNull();
  });

  it('zooms out to zoom 1 where it is, not to the middle', () => {
    const moves = planCamera({ ...base, actions: [click(2000, 1200)], window: win, follow: true, camera: { ...camera, auto: true } });
    expect(moves.map((m) => m.to)).toEqual([
      { z: 1.5, cx: 1130, cy: 400 },
      { z: 1, cx: 1055, cy: 400 },
    ]);
  });
});
