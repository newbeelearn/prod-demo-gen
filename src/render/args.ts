export interface CaptionStyle {
  fontName: string;
  fontSize: number;
  primaryColour: string;
  outlineColour: string;
  borderStyle: number;
  marginV: number;
}

export interface RenderOptions {
  video: string;
  audio: string;
  subtitles: string | null;
  output: string;
  totalMs: number;
  fps: number;
  width: number;
  height: number;
  draft: boolean;
  style: CaptionStyle;
  // the camera filters (see camera.ts); null or missing: the whole page all the time
  camera?: string | null;
  // the frame picture (see frame.ts) and where the page goes inside it; null or missing: no frame.
  // A frame without a picture puts the page on a black canvas (another shape with fit pad).
  frame?: { image: string | null; content: { x: number; y: number; width: number; height: number } } | null;
  // the picture after the camera, before the captions, when it is not width x height (another shape with fit crop)
  scaleTo?: { width: number; height: number };
}

function subtitlesFilter(o: RenderOptions): string {
  return `subtitles=${o.subtitles}:original_size=${o.width}x${o.height}:force_style='${buildForceStyle(o.style)}'`;
}

export function buildForceStyle(style: CaptionStyle): string {
  return [
    `FontName=${style.fontName}`,
    `FontSize=${style.fontSize}`,
    `PrimaryColour=${style.primaryColour}`,
    `OutlineColour=${style.outlineColour}`,
    `BorderStyle=${style.borderStyle}`,
    `MarginV=${style.marginV}`,
    'Alignment=2',
  ].join(',');
}

export function buildVideoFilter(o: RenderOptions): string {
  const parts = [`fps=${o.fps}`];
  if (o.camera) parts.push(o.camera);
  if (o.scaleTo) parts.push(`scale=${o.scaleTo.width}:${o.scaleTo.height}:flags=lanczos`);
  if (o.subtitles !== null) parts.push(subtitlesFilter(o));
  if (o.draft) parts.push('scale=640:-2');
  return parts.join(',');
}

// With a frame: the page (with its camera) is scaled into the hole of the frame picture, on a plain canvas,
// and the captions are drawn over the whole picture.
export function buildFrameGraph(o: RenderOptions): string {
  if (!o.frame) throw new Error('internal: buildFrameGraph without a frame');
  const c = o.frame.content;
  const page = [`fps=${o.fps}`, ...(o.camera ? [o.camera] : []), `scale=${c.width}:${c.height}:flags=lanczos`].join(',');
  const after: string[] = [];
  if (o.subtitles !== null) after.push(subtitlesFilter(o));
  if (o.draft) after.push('scale=640:-2');
  const tail = after.length > 0 ? `,${after.join(',')}` : '';
  const head = [`[0:v]${page}[page]`, `color=c=black:s=${o.width}x${o.height}:r=${o.fps}[canvas]`];
  if (o.frame.image === null) return [...head, `[canvas][page]overlay=x=${c.x}:y=${c.y}:shortest=1${tail}[v]`].join(';');
  return [
    ...head,
    `[canvas][page]overlay=x=${c.x}:y=${c.y}:shortest=1[under]`,
    `[under][2:v]overlay=x=0:y=0:shortest=1${tail}[v]`,
  ].join(';');
}

export function buildRenderArgs(o: RenderOptions): string[] {
  const video = !o.frame
    ? ['-vf', buildVideoFilter(o), '-map', '0:v:0']
    : o.frame.image === null
      ? ['-filter_complex', buildFrameGraph(o), '-map', '[v]']
      : ['-loop', '1', '-framerate', String(o.fps), '-i', o.frame.image, '-filter_complex', buildFrameGraph(o), '-map', '[v]'];
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    o.video,
    '-i',
    o.audio,
    ...video,
    '-map',
    '1:a:0',
    '-t',
    (o.totalMs / 1000).toFixed(3),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    o.draft ? 'ultrafast' : 'medium',
    '-crf',
    o.draft ? '32' : '20',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    o.output,
  ];
}

export function shellQuote(arg: string): string {
  return /^[A-Za-z0-9_\-./:=+,%@]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function formatCommand(args: string[]): string {
  return ['ffmpeg', ...args].map(shellQuote).join(' ');
}
