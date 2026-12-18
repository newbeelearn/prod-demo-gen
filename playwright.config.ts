import * as path from 'node:path';
import { defineConfig } from '@playwright/test';
import { resolveBrowser } from './src/browser-channel';
import { loadRun } from './src/runtime/run-file';

const run = loadRun();
const recording = run !== null && run.mode === 'record';
const browser = resolveBrowser(run ? run.config.browser.channel : 'auto');

export default defineConfig({
  testDir: 'demos',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: recording ? 0 : 60_000,
  outputDir: run ? path.join(run.outDir, 'test-results') : 'test-results',
  use: {
    viewport: run
      ? { width: run.config.video.width, height: run.config.video.height }
      : { width: 1280, height: 800 },
    // a format recorded on its own may ask for a phone: touch events and the page's mobile viewport rules
    ...(run?.take?.mobile === true ? { isMobile: true, hasTouch: true } : {}),
    ...(browser.channel !== undefined ? { channel: browser.channel } : {}),
    launchOptions: { slowMo: recording && run ? run.config.slowMo : 0 },
    trace: recording && run !== null && run.config.trace ? 'on' : 'off',
  },
});