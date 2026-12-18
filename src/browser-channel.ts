// Which browser pdg starts. "auto" uses the Chromium that Playwright installed and, when it is missing,
// Google Chrome or Microsoft Edge installed on the computer. The other values force one of them.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { chromium } from 'playwright-core';

export type BrowserChoice = 'auto' | 'chromium' | 'chrome' | 'msedge';

export interface ResolvedBrowser {
  // the Playwright channel to pass on (undefined: Playwright's own Chromium)
  channel: 'chrome' | 'msedge' | undefined;
  // what was found, for doctor and error messages
  executable: string | null;
  name: string;
}

interface Probe {
  exists: (file: string) => boolean;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  bundled: () => string;
}

const realProbe: Probe = {
  exists: (file) => fs.existsSync(file),
  platform: process.platform,
  env: process.env,
  bundled: () => chromium.executablePath(),
};

// The places Playwright itself looks for the stable channels.
export function channelPaths(channel: 'chrome' | 'msedge', platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'linux') {
    return channel === 'chrome' ? ['/opt/google/chrome/chrome'] : ['/opt/microsoft/msedge/msedge'];
  }
  if (platform === 'darwin') {
    return channel === 'chrome'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
      : ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  }
  if (platform === 'win32') {
    const roots = [env.LOCALAPPDATA, env.PROGRAMFILES, env['PROGRAMFILES(X86)']].filter(
      (r): r is string => r !== undefined && r !== '',
    );
    const rel = channel === 'chrome' ? 'Google\\Chrome\\Application\\chrome.exe' : 'Microsoft\\Edge\\Application\\msedge.exe';
    return roots.map((r) => path.win32.join(r, rel));
  }
  return [];
}

function findChannel(channel: 'chrome' | 'msedge', probe: Probe): string | null {
  return channelPaths(channel, probe.platform, probe.env).find((p) => probe.exists(p)) ?? null;
}

function bundledPath(probe: Probe): string | null {
  try {
    const p = probe.bundled();
    return probe.exists(p) ? p : null;
  } catch {
    return null;
  }
}

export function resolveBrowser(choice: BrowserChoice, probe: Probe = realProbe): ResolvedBrowser {
  if (choice === 'chromium') return { channel: undefined, executable: bundledPath(probe), name: 'Playwright Chromium' };
  if (choice === 'chrome') return { channel: 'chrome', executable: findChannel('chrome', probe), name: 'Google Chrome' };
  if (choice === 'msedge') return { channel: 'msedge', executable: findChannel('msedge', probe), name: 'Microsoft Edge' };
  const bundled = bundledPath(probe);
  if (bundled !== null) return { channel: undefined, executable: bundled, name: 'Playwright Chromium' };
  const chrome = findChannel('chrome', probe);
  if (chrome !== null) return { channel: 'chrome', executable: chrome, name: 'Google Chrome' };
  const edge = findChannel('msedge', probe);
  if (edge !== null) return { channel: 'msedge', executable: edge, name: 'Microsoft Edge' };
  return { channel: undefined, executable: null, name: 'Playwright Chromium' };
}

export function missingBrowserHint(resolved: ResolvedBrowser): string {
  return resolved.channel === undefined
    ? 'not installed: run "pdg setup" (or "npx playwright install chromium"), or install Google Chrome or Microsoft Edge'
    : `${resolved.name} not found where Playwright looks for it; install it or set browser.channel to "auto"`;
}

