// The frame around the video: a background and a window (with or without an address bar) that holds the page.
// It is one picture with a transparent hole where the page shows through; ffmpeg lays the page under it.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface FrameSettings {
  style: 'none' | 'browser' | 'plain';
  preset: 'snow' | 'ink' | 'ocean' | 'sunset';
  background?: string;
  bar?: 'light' | 'dark';
  padding: number;
  radius: number;
  shadow: boolean;
  url?: string;
}

export interface FrameLayout {
  width: number;
  height: number;
  // the window, the bar height and the place of the page inside it
  window: { x: number; y: number; width: number; height: number };
  bar: number;
  content: { x: number; y: number; width: number; height: number };
}

export const PRESETS: Record<FrameSettings['preset'], { background: string; bar: 'light' | 'dark' }> = {
  snow: { background: '#eef2f7,#dde3ec', bar: 'light' },
  ink: { background: '#0f172a,#1e293b', bar: 'dark' },
  ocean: { background: '#1d4ed8,#06b6d4', bar: 'light' },
  sunset: { background: '#f97316,#db2777', bar: 'light' },
};

const BARS = {
  light: { fill: '#f3f4f6', line: '#e5e7eb', pill: '#ffffff', text: '#4b5563' },
  dark: { fill: '#1f2937', line: '#111827', pill: '#111827', text: '#d1d5db' },
};

const even = (v: number): number => 2 * Math.round(v / 2);

// `page` is the size of the recorded page when it differs from the picture (another shape); the window keeps its shape.
export function frameLayout(
  frame: FrameSettings,
  width: number,
  height: number,
  page: { width: number; height: number } = { width, height },
): FrameLayout {
  const bar = frame.style === 'browser' ? Math.min(48, Math.max(28, Math.round(Math.min(width, height) * 0.045))) : 0;
  const p = frame.padding;
  const s = Math.min((width - 2 * p) / page.width, (height - 2 * p - bar) / page.height);
  if (!(s * Math.max(page.width / width, page.height / height) > 0.2)) {
    throw new Error(`frame.padding ${p} leaves no room for the page in a ${width}x${height} video`);
  }
  const cw = even(page.width * s);
  const ch = even(page.height * s);
  const x = Math.round((width - cw) / 2);
  const y = Math.round((height - ch - bar) / 2);
  return { width, height, window: { x, y, width: cw, height: ch + bar }, bar, content: { x, y: y + bar, width: cw, height: ch } };
}

// The address as the bar shows it: no scheme, no trailing slash; a local file by its name.
export function displayUrl(url: string | null | undefined): string {
  if (url === null || url === undefined || url === '' || url === 'about:blank') return '';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return decodeURIComponent(u.pathname.split('/').pop() ?? '');
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}`;
  } catch {
    return url;
  }
}

function xml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  const q = Math.min(r, w / 2, h / 2);
  return `M${x + q} ${y}H${x + w - q}A${q} ${q} 0 0 1 ${x + w} ${y + q}V${y + h - q}A${q} ${q} 0 0 1 ${x + w - q} ${y + h}H${x + q}A${q} ${q} 0 0 1 ${x} ${y + h - q}V${y + q}A${q} ${q} 0 0 1 ${x + q} ${y}Z`;
}

export function frameSvg(frame: FrameSettings, layout: FrameLayout, pageUrl: string | null): string {
  const { width: W, height: H, window: win, bar } = layout;
  const preset = PRESETS[frame.preset];
  const colors = (frame.background ?? preset.background).split(',').map((c) => c.trim()).filter((c) => c !== '');
  const theme = BARS[frame.bar ?? preset.bar];
  const r = frame.radius;
  const windowPath = roundedRect(win.x, win.y, win.width, win.height, r);
  const fill = colors.length > 1 ? 'url(#bg)' : xml(colors[0] ?? '#ffffff');
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    '<defs>',
    colors.length > 1
      ? `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${xml(colors[0])}"/><stop offset="1" stop-color="${xml(colors[1])}"/></linearGradient>`
      : '',
    `<clipPath id="outside"><path clip-rule="evenodd" d="M0 0H${W}V${H}H0Z${windowPath}"/></clipPath>`,
    `<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${Math.max(4, Math.round(frame.padding / 3))}"/></filter>`,
    '</defs>',
    `<rect width="${W}" height="${H}" fill="${fill}" clip-path="url(#outside)"/>`,
  ];
  if (frame.shadow) {
    parts.push(
      `<g clip-path="url(#outside)"><path d="${roundedRect(win.x, win.y + Math.round(frame.padding / 6), win.width, win.height, r)}" fill="rgba(15,23,42,0.35)" filter="url(#shadow)"/></g>`,
    );
  }
  if (bar > 0) {
    const top = `M${win.x} ${win.y + bar}V${win.y + Math.min(r, bar)}A${Math.min(r, bar)} ${Math.min(r, bar)} 0 0 1 ${win.x + Math.min(r, bar)} ${win.y}H${win.x + win.width - Math.min(r, bar)}A${Math.min(r, bar)} ${Math.min(r, bar)} 0 0 1 ${win.x + win.width} ${win.y + Math.min(r, bar)}V${win.y + bar}Z`;
    parts.push(`<path d="${top}" fill="${theme.fill}"/>`);
    parts.push(`<rect x="${win.x}" y="${win.y + bar - 1}" width="${win.width}" height="1" fill="${theme.line}"/>`);
    const dot = Math.max(5, Math.round(bar * 0.13));
    const cy = win.y + bar / 2;
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
      parts.push(`<circle cx="${win.x + bar * 0.5 + i * dot * 3.2}" cy="${cy}" r="${dot}" fill="${c}"/>`);
    });
    const shown = frame.url !== undefined ? frame.url : displayUrl(pageUrl);
    if (shown !== '') {
      const pillW = Math.round(win.width * 0.5);
      const pillH = Math.round(bar * 0.62);
      const px = Math.round(win.x + (win.width - pillW) / 2);
      parts.push(`<path d="${roundedRect(px, Math.round(cy - pillH / 2), pillW, pillH, pillH / 2)}" fill="${theme.pill}"/>`);
      parts.push(
        `<text x="${win.x + win.width / 2}" y="${cy}" fill="${theme.text}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="${Math.round(bar * 0.36)}" text-anchor="middle" dominant-baseline="central">${xml(shown.length > 70 ? `${shown.slice(0, 69)}…` : shown)}</text>`,
      );
    }
  }
  parts.push('</svg>');
  return parts.filter((p) => p !== '').join('\n') + '\n';
}

// Turns the SVG into a PNG with a transparent hole, with the browser pdg records with (a child process,
// so that the render stays synchronous). The file name holds a hash of the SVG: an unchanged frame is reused.
export function frameImage(svg: string, width: number, height: number, dir: string, channel?: 'chrome' | 'msedge'): string {
  const name = `frame-${createHash('sha256').update(svg).digest('hex').slice(0, 12)}.png`;
  const out = path.join(dir, name);
  if (fs.existsSync(out)) return name;
  for (const old of fs.readdirSync(dir).filter((f) => /^frame-[0-9a-f]{12}\.png$/.test(f))) fs.rmSync(path.join(dir, old), { force: true });
  const script = `
const { chromium } = require(${JSON.stringify(require.resolve('playwright-core'))});
const job = JSON.parse(process.env.PDG_FRAME_JOB);
(async () => {
  const browser = await chromium.launch(job.channel ? { channel: job.channel } : {});
  try {
    const page = await browser.newPage({ viewport: { width: job.width, height: job.height } });
    await page.setContent('<html><body style="margin:0;background:transparent">' + job.svg + '</body></html>');
    await page.screenshot({ path: job.out, omitBackground: true });
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });`;
  const result = spawnSync(process.execPath, ['-e', script], {
    encoding: 'utf8',
    env: { ...process.env, PDG_FRAME_JOB: JSON.stringify({ svg, width, height, out, channel }) },
  });
  if (result.status !== 0 || !fs.existsSync(out)) {
    throw new Error(`could not draw the frame: ${(result.stderr || result.error?.message || 'no picture').trim().split('\n')[0]}`);
  }
  return name;
}
