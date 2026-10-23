import { chromium } from 'playwright-core';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

async function run(animate: boolean, tailMs: number, fps?: number) {
  const outDir = path.join('.build', 'probe');
  fs.mkdirSync(outDir, { recursive: true });
  const video = path.join(outDir, `probe-${animate ? 'anim' : 'static'}-${tailMs}-${fps ?? 'def'}.webm`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const anim = animate ? 'animation:m 2s linear infinite alternate;' : '';
  await page.setContent(
    `<body style="margin:0;background:#fff"><style>@keyframes m{from{left:0}to{left:1100px}}` +
      `#b{position:absolute;top:300px;width:100px;height:40px;background:#06c;${anim}}</style><div id="b"></div></body>`,
  );

  const frames: number[] = [];
  await page.screencast.start({
    path: video,
    size: { width: 1280, height: 800 },
    ...(fps ? { fps } : {}),
    onFrame: ({ timestamp }) => {
      frames.push(timestamp);
    },
  });
  const tAfterStart = Date.now();
  await page.waitForTimeout(2000);
  const flashOn = Date.now();
  await page.evaluate(() => {
    document.body.style.background = '#f00';
  });
  await page.waitForTimeout(1000);
  const flashOff = Date.now();
  await page.evaluate(() => {
    document.body.style.background = '#fff';
  });
  await page.waitForTimeout(tailMs);
  await page.screencast.stop();
  const afterStop = Date.now();
  await context.close();
  await browser.close();

  const first = frames[0];
  const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], {
    encoding: 'utf8',
  }).trim();
  const rate = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', video],
    { encoding: 'utf8' },
  ).trim();
  const det = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-i', video, '-vf', "select='gt(scene,0.3)',showinfo", '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  const pts = [...det.stderr.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1]));

  return {
    animate,
    tailMs,
    fps: fps ?? null,
    frames: frames.length,
    firstFrameAfterStartMs: Math.round(first - tAfterStart),
    lastFrameRelFirstMs: Math.round(frames[frames.length - 1] - first),
    flashOnRelFirstMs: Math.round(flashOn - first),
    flashOffRelFirstMs: Math.round(flashOff - first),
    stopRelFirstMs: Math.round(afterStop - first),
    videoDurationMs: Math.round(Number(dur) * 1000),
    rFrameRate: rate,
    flashPts: pts,
  };
}

async function main(): Promise<void> {
  const combos: [boolean, number, number?][] = [
    [false, 500],
    [true, 500],
    [true, 4000],
    [true, 500, 30],
  ];
  for (const [animate, tail, fps] of combos) {
    console.log(JSON.stringify(await run(animate, tail, fps)));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
