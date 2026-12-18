// The sizes of the other shapes of a demo (outputs.formats): the picture, the part of the page it shows,
// and the window a format recorded on its own is recorded in.
import type { OutputFormat } from '../schemas/index';

export interface Size {
  width: number;
  height: number;
}

const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2));

export function parseAspect(aspect: string): { a: number; b: number } {
  const m = /^([1-9][0-9]?):([1-9][0-9]?)$/.exec(aspect);
  if (m === null) throw new Error(`aspect "${aspect}" is not width:height, like 9:16`);
  return { a: Number(m[1]), b: Number(m[2]) };
}

// The picture of a format: `width` wide when set, else with the long side of the main video.
export function outputSize(format: Pick<OutputFormat, 'aspect' | 'width'>, main: Size): Size {
  const { a, b } = parseAspect(format.aspect);
  if (format.width !== undefined) return { width: even(format.width), height: even((format.width * b) / a) };
  const long = Math.max(main.width, main.height);
  return a >= b ? { width: even(long), height: even((long * b) / a) } : { width: even((long * a) / b), height: even(long) };
}

// The window of a format recorded on its own: its viewport, else 960 px on the long side in its shape.
export function recordViewport(format: Pick<OutputFormat, 'aspect' | 'viewport'>): Size {
  if (format.viewport !== undefined) return { width: format.viewport.width, height: format.viewport.height };
  const { a, b } = parseAspect(format.aspect);
  return a >= b ? { width: 960, height: even((960 * b) / a) } : { width: even((960 * a) / b), height: 960 };
}

// The largest part of the page in the shape of the format (what a crop shows at zoom 1).
export function cropWindow(page: Size, aspect: string): Size {
  const { a, b } = parseAspect(aspect);
  if (page.width * b > page.height * a) return { width: Math.min(page.width, even((page.height * a) / b)), height: page.height };
  return { width: page.width, height: Math.min(page.height, even((page.width * b) / a)) };
}
