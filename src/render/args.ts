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
  if (o.subtitles !== null) {
    parts.push(`subtitles=${o.subtitles}:original_size=${o.width}x${o.height}:force_style='${buildForceStyle(o.style)}'`);
  }
  if (o.draft) parts.push('scale=640:-2');
  return parts.join(',');
}

export function buildRenderArgs(o: RenderOptions): string[] {
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    o.video,
    '-i',
    o.audio,
    '-vf',
    buildVideoFilter(o),
    '-map',
    '0:v:0',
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
