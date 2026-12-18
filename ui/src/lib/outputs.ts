// The outputs editor of the studio: the formats and the extras as form rows, and back to the demo settings.
// Pure functions: no DOM, no Preact (tested in tests/ui-lib.test.ts).

export const ASPECTS = ['9:16', '1:1', '4:5', '16:9', '4:3'] as const;

export interface FormatRow {
  name: string;
  aspect: string;
  mode: 'reframe' | 'record';
  fit: 'crop' | 'pad';
  // record only; empty: the default window of the shape
  viewportWidth: string;
  viewportHeight: string;
  mobile: boolean;
}

export interface OutputChoices {
  formats: FormatRow[];
  gif: boolean;
  poster: boolean;
  sheet: boolean;
  vision: boolean;
}

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});

// The choices as the effective settings of the demo have them.
export function choicesOf(effective: unknown): OutputChoices {
  const c = obj(effective);
  const outputs = obj(c.outputs);
  const review = obj(c.review);
  const formats = Array.isArray(outputs.formats) ? outputs.formats.map(obj) : [];
  return {
    formats: formats.map((f) => {
      const viewport = obj(f.viewport);
      return {
        name: String(f.name ?? ''),
        aspect: String(f.aspect ?? '9:16'),
        mode: f.mode === 'record' ? 'record' : 'reframe',
        fit: f.fit === 'pad' ? 'pad' : 'crop',
        viewportWidth: viewport.width === undefined ? '' : String(viewport.width),
        viewportHeight: viewport.height === undefined ? '' : String(viewport.height),
        mobile: f.mobile === true,
      };
    }),
    gif: obj(outputs.gif).enabled === true,
    poster: obj(outputs.poster).enabled === true,
    sheet: review.sheet === true,
    vision: review.vision === true,
  };
}

// A new row: the next free name for a shape.
export function newFormat(rows: FormatRow[], aspect: string = '9:16'): FormatRow {
  const base = aspect === '9:16' ? 'vertical' : aspect === '1:1' ? 'square' : aspect === '4:5' ? 'portrait' : 'wide';
  let name = base;
  for (let n = 2; rows.some((r) => r.name === name); n++) name = `${base}-${n}`;
  return { name, aspect, mode: 'reframe', fit: 'crop', viewportWidth: '', viewportHeight: '', mobile: false };
}

// What is wrong with the rows, one line each; empty when they can be saved.
export function choiceProblems(choices: OutputChoices): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of choices.formats) {
    const label = r.name === '' ? 'a format' : `format "${r.name}"`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.name)) out.push(`${label}: the name must be kebab-case, like vertical or square-feed`);
    else if (r.name === 'demo') out.push(`${label}: the name "demo" is taken by the main video`);
    else if (seen.has(r.name)) out.push(`${label}: two formats have this name`);
    seen.add(r.name);
    if (!/^[1-9][0-9]?:[1-9][0-9]?$/.test(r.aspect)) out.push(`${label}: the shape must be width:height, like 9:16`);
    if (r.mode === 'record' && (r.viewportWidth !== '' || r.viewportHeight !== '')) {
      const w = Number(r.viewportWidth);
      const h = Number(r.viewportHeight);
      if (!Number.isInteger(w) || !Number.isInteger(h) || w < 200 || h < 200 || w > 3840 || h > 3840) {
        out.push(`${label}: the window needs a width and a height from 200 to 3840 px (or neither)`);
      }
    }
  }
  if (choices.vision && !choices.sheet) out.push('the vision check needs the review sheet');
  return out;
}

// The demo settings with the choices in them; the other settings of outputs and review stay.
export function withChoices(demoSettings: Obj | null, choices: OutputChoices): Obj {
  const settings: Obj = { ...(demoSettings ?? {}) };
  const outputs = obj(settings.outputs);
  const formats = choices.formats.map((r) => {
    const f: Obj = { name: r.name, aspect: r.aspect, mode: r.mode };
    if (r.mode === 'reframe') f.fit = r.fit;
    if (r.mode === 'record') {
      if (r.viewportWidth !== '' && r.viewportHeight !== '') f.viewport = { width: Number(r.viewportWidth), height: Number(r.viewportHeight) };
      if (r.mobile) f.mobile = true;
    }
    return f;
  });
  settings.outputs = {
    ...outputs,
    formats,
    gif: { ...obj(outputs.gif), enabled: choices.gif },
    poster: { ...obj(outputs.poster), enabled: choices.poster },
  };
  settings.review = { ...obj(settings.review), sheet: choices.sheet, vision: choices.vision && choices.sheet };
  return settings;
}

// How a made output is named in the list.
export function outputLabel(item: { kind: string; name: string; aspect?: string; mode?: string }): string {
  if (item.kind === 'format') return `${item.name} (${item.aspect ?? '?'}, ${item.mode === 'record' ? 'recorded in this shape' : 'cut from the recording'})`;
  if (item.kind === 'gif') return 'GIF';
  if (item.kind === 'poster') return 'Poster';
  return 'Review sheet (page)';
}
