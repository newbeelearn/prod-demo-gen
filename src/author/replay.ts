import * as nodeModule from 'node:module';
import { outlineSource } from '../ast/outline';
import { parseSpec } from '../ast/source';
import type { StitchMode } from '../ast/stitch';

export interface ReplayPlan {
  code: string;
  statements: number;
  point: string;
}

const isEnd = (text: string): boolean => /^await demo\.end\(/.test(text);
const isGoto = (text: string): boolean => /^await page\.goto\(/.test(text);

// Node 22.13+ can strip TypeScript types without a compiler; older versions get the code as it is.
function stripTypes(code: string): string {
  const strip = (nodeModule as { stripTypeScriptTypes?: (code: string) => string }).stripTypeScriptTypes;
  if (typeof strip !== 'function') return code;
  const emit = process.emitWarning;
  process.emitWarning = (() => undefined) as typeof process.emitWarning;
  try {
    return strip(code);
  } finally {
    process.emitWarning = emit;
  }
}

// The statements of the spec that bring the browser to the point where the new steps of a stitch mode go:
// the start of the scene for replace, the end of the scene for after, the end of the demo for append.
// A first "await page.goto(...)" is left out, because the author opens the start URL itself.
export function replayPlan(source: string, label: string, mode: StitchMode): ReplayPlan {
  const spec = parseSpec(source, label);
  const items = outlineSource(source, label).items;
  let stop: number;
  let point: string;
  if (mode.kind === 'append') {
    stop = items.findIndex((item) => item.kind === 'statement' && isEnd(item.text));
    if (stop < 0) stop = items.length;
    point = 'the end of the demo';
  } else {
    const marker = items.findIndex((item) => item.markerId === mode.scene);
    if (marker < 0) {
      const ids = items.map((item) => item.markerId).filter((id): id is string => id !== null);
      throw new Error(`scene "${mode.scene}" not found (scenes: ${ids.join(', ') || 'none'})`);
    }
    if (mode.kind === 'replace') {
      stop = marker;
      point = `the start of scene "${mode.scene}"`;
    } else {
      stop = items.findIndex((item, i) => i > marker && (item.kind === 'marker' || isEnd(item.text)));
      if (stop < 0) stop = items.length;
      point = `the end of scene "${mode.scene}"`;
    }
  }
  const start = items.length > 0 && isGoto(items[0].text) ? 1 : 0;
  const code = spec.statements
    .slice(start, Math.max(start, stop))
    .map((s) => source.slice(s.start, s.end))
    .join('\n');
  return { code: stripTypes(code), statements: Math.max(0, stop - start), point };
}
