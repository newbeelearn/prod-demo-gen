import type { LintIssue } from './lint';
import type { DurationsFile, NarrationFile, TimelineFile } from './schemas/index';

export interface PreviewData {
  demo: string;
  narration: NarrationFile;
  durations: DurationsFile | null;
  timeline: TimelineFile | null;
  issues: LintIssue[];
  video: string | null;
  syncOffsetMs: number;
}

export function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPreviewHtml(d: PreviewData): string {
  const rows = d.narration.scenes.map((s) => {
    const entry = d.durations?.scenes[s.id];
    const tl = d.timeline?.scenes.find((t) => t.id === s.id);
    const audio = entry
      ? `<audio controls preload="none" src="${esc(entry.file)}"></audio> ${entry.durationMs} ms`
      : '-';
    let time = '-';
    if (tl) {
      time =
        d.video !== null
          ? `<button type="button" data-start="${(tl.startMs + d.syncOffsetMs) / 1000}">&#9654; ${tl.startMs}-${tl.endMs} ms</button>`
          : `${tl.startMs}-${tl.endMs} ms`;
    }
    const caption = s.narration === null ? '' : (s.caption ?? s.narration);
    return [
      '<tr>',
      `<td>${s.order + 1}</td>`,
      `<td>${esc(s.id)}</td>`,
      `<td>${s.narration === null ? '(silent)' : esc(s.narration)}</td>`,
      `<td>${esc(caption)}</td>`,
      `<td>${s.tts === null ? '' : esc(s.tts)}</td>`,
      `<td>${audio}</td>`,
      `<td>${time}</td>`,
      '</tr>',
    ].join('');
  });

  const warnings =
    d.issues.length === 0
      ? '<p>No lint warnings.</p>'
      : `<ul class="warn">${d.issues
          .map((i) => `<li>[${esc(i.code)}] ${esc(i.scene)}: ${esc(i.message)}</li>`)
          .join('')}</ul>`;
  const video =
    d.video !== null ? `<video id="v" controls src="${esc(d.video)}" width="640"></video>` : '<p>No rendered video yet.</p>';

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>Preview: ${esc(d.demo)}</title>`,
    '<style>body{font-family:sans-serif;margin:24px}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:6px;vertical-align:top}.warn{color:#a40}</style>',
    '</head>',
    '<body>',
    `<h1>${esc(d.demo)}</h1>`,
    video,
    '<h2>Warnings</h2>',
    warnings,
    '<h2>Scenes</h2>',
    '<table>',
    '<thead><tr><th>#</th><th>Scene</th><th>Narration</th><th>Caption</th><th>Spoken text</th><th>Audio</th><th>Time</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
    '<script>',
    "document.querySelectorAll('button[data-start]').forEach(function (b) {",
    "  b.addEventListener('click', function () {",
    "    var v = document.getElementById('v');",
    '    if (v) { v.currentTime = parseFloat(b.dataset.start); v.play(); }',
    '  });',
    '});',
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
