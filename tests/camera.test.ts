import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { cameraFilter, clampView, fitZoom, planCamera, type CameraInput } from '../src/render/camera';
import type { TimelineAction, TimelineScene } from '../src/schemas/index';

const camera = { auto: true, zoom: 1.5, focusZoom: 2.2, transitionMs: 500, holdMs: 1500 };
const scene = (id: string, startMs: number, endMs: number, zoom?: boolean): TimelineScene => ({
  id,
  startMs,
  endMs,
  narrationStartMs: null,
  audioMs: 0,
  caption: null,
  text: null,
  ...(zoom === undefined ? {} : { zoom }),
});
const click = (atMs: number, x: number, y: number, sceneId = 'a'): TimelineAction => ({ atMs, kind: 'click', scene: sceneId, x, y, box: null });
const input = (over: Partial<CameraInput> = {}): CameraInput => ({
  actions: [],
  scenes: [scene('a', 0, 10000)],
  width: 1280,
  height: 800,
  camera,
  offsetMs: 0,
  totalMs: 10000,
  ...over,
});

describe('views', () => {
  it('keeps a zoomed view inside the video', () => {
    expect(clampView({ z: 2, cx: 10, cy: 790 }, 1280, 800)).toEqual({ z: 2, cx: 320, cy: 600 });
    expect(clampView({ z: 0.5, cx: 0, cy: 0 }, 1280, 800)).toEqual({ z: 1, cx: 640, cy: 400 });
  });

  it('fits a box with a margin, up to the limit', () => {
    expect(fitZoom({ width: 100, height: 40 }, 1280, 800, 2.2)).toBe(2.2);
    expect(fitZoom({ width: 800, height: 100 }, 1280, 800, 2.2)).toBeCloseTo(1.28);
    expect(fitZoom({ width: 2000, height: 2000 }, 1280, 800, 2.2)).toBe(1);
  });
});

describe('planCamera', () => {
  it('does nothing without actions, or when auto is off and there is no focus shot', () => {
    expect(planCamera(input())).toEqual([]);
    expect(planCamera(input({ actions: [click(2000, 100, 100)], camera: { ...camera, auto: false } }))).toEqual([]);
  });

  it('arrives at a click when it happens, stays, then goes back to the whole page', () => {
    const moves = planCamera(input({ actions: [click(2000, 640, 400)] }));
    expect(moves).toEqual([
      { startMs: 1500, endMs: 2000, from: { z: 1, cx: 640, cy: 400 }, to: { z: 1.5, cx: 640, cy: 400 } },
      { startMs: 3500, endMs: 4000, from: { z: 1.5, cx: 640, cy: 400 }, to: { z: 1, cx: 640, cy: 400 } },
    ]);
  });

  it('stays still for a nearby click and pans to a far one', () => {
    const moves = planCamera(input({ actions: [click(2000, 640, 400), click(2600, 660, 410), click(3200, 1200, 100)] }));
    expect(moves.map((m) => [m.startMs, m.to])).toEqual([
      [1500, { z: 1.5, cx: 640, cy: 400 }],
      [2700, { z: 1.5, cx: 853.33, cy: 266.67 }],
      [4700, { z: 1, cx: 640, cy: 400 }],
    ]);
  });

  it('a scene with zoom false gets no zoom, and a zoom ends when it starts', () => {
    const scenes = [scene('a', 0, 2500), scene('b', 2500, 10000, false)];
    const moves = planCamera(input({ scenes, actions: [click(2000, 640, 400), click(4000, 100, 100, 'b')] }));
    expect(moves.map((m) => [m.startMs, m.endMs, m.to.z])).toEqual([
      [1500, 2000, 1.5],
      [2500, 3000, 1],
    ]);
  });

  it('a focus shot zooms even with auto off, fits the element and holds for its pause', () => {
    const focus: TimelineAction = { atMs: 3000, kind: 'focus', scene: 'a', x: 640, y: 400, box: { x: 440, y: 380, width: 400, height: 40 }, pauseMs: 2000 };
    const moves = planCamera(input({ actions: [focus], camera: { ...camera, auto: false } }));
    expect(moves).toEqual([
      { startMs: 2500, endMs: 3000, from: { z: 1, cx: 640, cy: 400 }, to: { z: 2.2, cx: 640, cy: 400 } },
      { startMs: 5000, endMs: 5500, from: { z: 2.2, cx: 640, cy: 400 }, to: { z: 1, cx: 640, cy: 400 } },
    ]);
  });

  it('moves everything by the sync offset and stops at the end of the video', () => {
    const moves = planCamera(input({ actions: [click(2000, 640, 400)], offsetMs: 100, totalMs: 3000 }));
    expect(moves).toEqual([{ startMs: 1600, endMs: 2100, from: { z: 1, cx: 640, cy: 400 }, to: { z: 1.5, cx: 640, cy: 400 } }]);
  });
});

describe('cameraFilter', () => {
  it('is null when the camera does not move', () => {
    expect(cameraFilter([], 1280, 800)).toBeNull();
  });

  it('builds a scale and a crop that ffmpeg accepts', () => {
    const moves = planCamera(input({ actions: [click(500, 100, 100)], totalMs: 2000 }));
    const filter = cameraFilter(moves, 1280, 800) as string;
    expect(filter).toMatch(/^scale=w='2\*trunc\(1280\*\(if\(lt\(t,0\)/);
    expect(filter).toContain(':eval=frame');
    expect(filter).toContain('crop=1280:800:x=');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-camera-'));
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x800:rate=10:duration=2', '-vf', filter, '-y', path.join(dir, 'out.mp4')], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path.join(dir, 'out.mp4')], { encoding: 'utf8' });
    expect(probe.stdout.trim()).toBe('1280,800');
  }, 60_000);

  it('shows the part of the page the view points at', () => {
    const moves = [{ startMs: 0, endMs: 100, from: { z: 1, cx: 640, cy: 400 }, to: { z: 2, cx: 960, cy: 400 } }];
    const filter = cameraFilter(moves, 1280, 800) as string;
    // black left half, white right half: zoomed on the right half, the picture is white
    const r = spawnSync(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=1280x800:r=10:d=1,drawbox=x=640:y=0:w=640:h=800:color=white:t=fill',
        '-vf', filter, '-ss', '0.5', '-frames:v', '1', '-s', '16x10', '-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
      { maxBuffer: 1 << 20 },
    );
    expect(r.status, String(r.stderr)).toBe(0);
    const pixels = [...(r.stdout as Buffer)];
    expect(pixels).toHaveLength(160);
    expect(Math.min(...pixels)).toBeGreaterThan(200);
  }, 60_000);
});

