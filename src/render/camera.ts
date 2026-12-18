// The camera of the render: where it looks and how close, over time. It is planned from the actions of the
// recording (timeline.actions) and becomes a scale and a crop in ffmpeg, evaluated for every frame.
import type { TimelineAction, TimelineScene } from '../schemas/index';

export interface CameraSettings {
  auto: boolean;
  zoom: number;
  focusZoom: number;
  transitionMs: number;
  holdMs: number;
}

// z = zoom (1: the whole page), (cx, cy) = the point in the middle of the picture, in video pixels
export interface View {
  z: number;
  cx: number;
  cy: number;
}

export interface Move {
  startMs: number;
  endMs: number;
  from: View;
  to: View;
}

export interface CameraInput {
  actions: TimelineAction[];
  scenes: TimelineScene[];
  width: number;
  height: number;
  camera: CameraSettings;
  // the video lags the timeline by this much (syncOffsetMs)
  offsetMs: number;
  totalMs: number;
}

interface Shot {
  atMs: number;
  view: View;
  holdUntil: number;
}

// a target that is this close to the middle of the current view does not move the camera
const STEADY = 0.3;

const round = (v: number, digits = 2): number => Number(v.toFixed(digits));

// Keeps the zoomed picture inside the video.
export function clampView(view: View, width: number, height: number): View {
  const z = Math.max(1, view.z);
  const halfW = width / (2 * z);
  const halfH = height / (2 * z);
  return {
    z: round(z, 3),
    cx: round(Math.min(Math.max(view.cx, halfW), width - halfW)),
    cy: round(Math.min(Math.max(view.cy, halfH), height - halfH)),
  };
}

// The largest zoom up to `limit` at which the box still fits, with a margin around it.
export function fitZoom(box: { width: number; height: number }, width: number, height: number, limit: number): number {
  const fit = Math.min((width * 0.8) / Math.max(box.width, 1), (height * 0.8) / Math.max(box.height, 1));
  return Math.max(1, Math.min(limit, fit));
}

function sameView(a: View, b: View): boolean {
  return a.z === b.z && a.cx === b.cx && a.cy === b.cy;
}

function shotsOf(input: CameraInput): Shot[] {
  const { width, height, camera } = input;
  const zoomOff = new Set(input.scenes.filter((s) => s.zoom === false).map((s) => s.id));
  // a zoom ends at the latest when a scene that opted out starts
  const offStarts = input.scenes.filter((s) => s.zoom === false).map((s) => s.startMs + input.offsetMs);
  const capAt = (t: number): number => Math.min(...offStarts.filter((s) => s > t), Number.POSITIVE_INFINITY);
  const shots: Shot[] = [];
  for (const a of [...input.actions].sort((x, y) => x.atMs - y.atMs)) {
    const atMs = a.atMs + input.offsetMs;
    if (a.kind === 'focus') {
      const z = a.zoom ?? (a.box === null ? camera.focusZoom : fitZoom(a.box, width, height, camera.focusZoom));
      shots.push({ atMs, view: clampView({ z, cx: a.x, cy: a.y }, width, height), holdUntil: atMs + (a.pauseMs ?? 0) });
    } else if (camera.auto && camera.zoom > 1 && !(a.scene !== null && zoomOff.has(a.scene))) {
      shots.push({
        atMs,
        view: clampView({ z: camera.zoom, cx: a.x, cy: a.y }, width, height),
        holdUntil: Math.min(atMs + camera.holdMs, capAt(atMs)),
      });
    }
  }
  return shots;
}

export function planCamera(input: CameraInput): Move[] {
  const { width, height, totalMs } = input;
  const T = input.camera.transitionMs;
  const base: View = { z: 1, cx: round(width / 2), cy: round(height / 2) };
  const moves: Move[] = [];
  let view = base;
  let free = 0; // the camera is still until this time
  let holdEnd = 0;

  const push = (startMs: number, to: View): void => {
    const start = Math.max(startMs, free);
    if (start >= totalMs || sameView(view, to)) return;
    const end = Math.min(start + T, totalMs);
    moves.push({ startMs: Math.round(start), endMs: Math.round(end), from: view, to });
    view = to;
    free = end;
  };

  for (const shot of shotsOf(input)) {
    if (shot.atMs >= totalMs) break;
    const zoomed = !sameView(view, base);
    const steady =
      zoomed &&
      shot.view.z === view.z &&
      Math.abs(shot.view.cx - view.cx) <= (width / (2 * view.z)) * STEADY &&
      Math.abs(shot.view.cy - view.cy) <= (height / (2 * view.z)) * STEADY;
    if (steady && shot.atMs <= holdEnd) {
      holdEnd = Math.max(holdEnd, shot.holdUntil);
      continue;
    }
    // back to the whole page first when the last shot is long over
    if (zoomed && shot.atMs - T - holdEnd >= 2 * T) push(holdEnd, base);
    push(shot.atMs - T, shot.view);
    holdEnd = Math.max(shot.holdUntil, free);
  }
  if (!sameView(view, base) && holdEnd + T <= totalMs) push(holdEnd, base);
  return moves;
}

// One ffmpeg expression of t (seconds) for a value of the view: still between moves, eased during them.
function expression(moves: Move[], pick: (v: View) => number, initial: number): string {
  let expr = String(pick(moves.length === 0 ? { z: 1, cx: initial, cy: initial } : moves[moves.length - 1].to));
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const a = pick(m.from);
    const b = pick(m.to);
    const s = round(m.startMs / 1000, 3);
    const e = round(m.endMs / 1000, 3);
    const p = e > s ? `((t-${s})/${round(e - s, 3)})` : '1';
    const eased = a === b ? String(a) : `(${a}+(${round(b - a, 3)})*${p}*${p}*(3-2*${p}))`;
    expr = `if(lt(t,${s}),${String(a)},if(lt(t,${e}),${eased},${expr}))`;
  }
  return expr;
}

// The filters that apply the camera to a width x height video; null when the camera never moves.
export function cameraFilter(moves: Move[], width: number, height: number): string | null {
  if (moves.length === 0) return null;
  const z = expression(moves, (v) => v.z, 1);
  const cx = expression(moves, (v) => v.cx, 0);
  const cy = expression(moves, (v) => v.cy, 0);
  // crop keeps in_w and in_h of the first frame, so the scaled size is computed again from the zoom
  const sw = `2*trunc(${width}*(${z})/2)`;
  const sh = `2*trunc(${height}*(${z})/2)`;
  const crop =
    `crop=${width}:${height}` +
    `:x='max(0,min(${sw}-${width},(${cx})*${sw}/${width}-${width / 2}))'` +
    `:y='max(0,min(${sh}-${height},(${cy})*${sh}/${height}-${height / 2}))'`;
  return `scale=w='${sw}':h='${sh}':eval=frame:flags=bicubic,${crop}`;
}
