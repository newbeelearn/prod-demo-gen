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
  // the part of the video the picture shows at zoom 1 (a narrower shape cut from it); the whole video by default
  window?: { width: number; height: number };
  // the picture moves to every action, also without zoom, and stays there (for a narrower shape)
  follow?: boolean;
}

interface Shot {
  atMs: number;
  view: View;
  holdUntil: number;
}

// a target that is this close to the middle of the current view does not move the camera
const STEADY = 0.3;

const round = (v: number, digits = 2): number => Number(v.toFixed(digits));

// Keeps the zoomed picture inside the video; `win` is the part shown at zoom 1 (the whole video by default).
export function clampView(view: View, width: number, height: number, win: { width: number; height: number } = { width, height }): View {
  const z = Math.max(1, view.z);
  const halfW = win.width / (2 * z);
  const halfH = win.height / (2 * z);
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
  const win = input.window ?? { width, height };
  const zoomOff = new Set(input.scenes.filter((s) => s.zoom === false).map((s) => s.id));
  // a zoom ends at the latest when a scene that opted out starts
  const offStarts = input.scenes.filter((s) => s.zoom === false).map((s) => s.startMs + input.offsetMs);
  const capAt = (t: number): number => Math.min(...offStarts.filter((s) => s > t), Number.POSITIVE_INFINITY);
  const shots: Shot[] = [];
  for (const a of [...input.actions].sort((x, y) => x.atMs - y.atMs)) {
    const atMs = a.atMs + input.offsetMs;
    if (a.kind === 'focus') {
      const z = a.zoom ?? (a.box === null ? camera.focusZoom : fitZoom(a.box, win.width, win.height, camera.focusZoom));
      shots.push({ atMs, view: clampView({ z, cx: a.x, cy: a.y }, width, height, win), holdUntil: atMs + (a.pauseMs ?? 0) });
    } else if (camera.auto && camera.zoom > 1 && !(a.scene !== null && zoomOff.has(a.scene))) {
      shots.push({
        atMs,
        view: clampView({ z: camera.zoom, cx: a.x, cy: a.y }, width, height, win),
        holdUntil: Math.min(atMs + camera.holdMs, capAt(atMs)),
      });
    } else if (input.follow === true) {
      shots.push({ atMs, view: clampView({ z: 1, cx: a.x, cy: a.y }, width, height, win), holdUntil: atMs });
    }
  }
  return shots;
}

export function planCamera(input: CameraInput): Move[] {
  const { width, height, totalMs } = input;
  const win = input.window ?? { width, height };
  const follow = input.follow === true;
  const T = input.camera.transitionMs;
  const base: View = { z: 1, cx: round(width / 2), cy: round(height / 2) };
  // where the camera goes after a zoom: the whole page, or (following) zoom 1 where it is
  const rest = (v: View): View => (follow ? clampView({ z: 1, cx: v.cx, cy: v.cy }, width, height, win) : base);
  const moves: Move[] = [];
  const shots = shotsOf(input);
  // following, the picture starts where the first action is (a narrower shape would otherwise open on the middle)
  const start = follow && shots.length > 0 ? clampView({ z: 1, cx: shots[0].view.cx, cy: shots[0].view.cy }, width, height, win) : base;
  let view = start;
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

  for (const shot of shots) {
    if (shot.atMs >= totalMs) break;
    const zoomed = !sameView(view, rest(view));
    const steady =
      (zoomed || follow) &&
      shot.view.z === view.z &&
      Math.abs(shot.view.cx - view.cx) <= (win.width / (2 * view.z)) * STEADY &&
      Math.abs(shot.view.cy - view.cy) <= (win.height / (2 * view.z)) * STEADY;
    if (steady && (shot.atMs <= holdEnd || (follow && view.z === 1))) {
      holdEnd = Math.max(holdEnd, shot.holdUntil);
      continue;
    }
    // back to the whole page (or to zoom 1) first when the last shot is long over
    if (zoomed && shot.atMs - T - holdEnd >= 2 * T) push(holdEnd, rest(view));
    push(shot.atMs - T, shot.view);
    holdEnd = Math.max(shot.holdUntil, free);
  }
  if (!sameView(view, rest(view)) && holdEnd + T <= totalMs) push(holdEnd, rest(view));
  // a still picture away from the middle is one move that does not move
  if (moves.length === 0 && !sameView(start, base)) moves.push({ startMs: 0, endMs: 0, from: start, to: start });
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
// With `win`, the picture is that size (a narrower shape cut from the video around the camera).
export function cameraFilter(moves: Move[], width: number, height: number, win: { width: number; height: number } = { width, height }): string | null {
  const cw = win.width;
  const ch = win.height;
  if (moves.length === 0) return cw === width && ch === height ? null : `crop=${cw}:${ch}`;
  const z = expression(moves, (v) => v.z, 1);
  const cx = expression(moves, (v) => v.cx, 0);
  const cy = expression(moves, (v) => v.cy, 0);
  // crop keeps in_w and in_h of the first frame, so the scaled size is computed again from the zoom
  const sw = `2*trunc(${width}*(${z})/2)`;
  const sh = `2*trunc(${height}*(${z})/2)`;
  const crop =
    `crop=${cw}:${ch}` +
    `:x='max(0,min(${sw}-${cw},(${cx})*${sw}/${width}-${cw / 2}))'` +
    `:y='max(0,min(${sh}-${ch},(${cy})*${sh}/${height}-${ch / 2}))'`;
  return `scale=w='${sw}':h='${sh}':eval=frame:flags=bicubic,${crop}`;
}
