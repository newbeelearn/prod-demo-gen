import { describe, it, expect } from 'vitest';
import { channelPaths, missingBrowserHint, resolveBrowser } from '../src/browser-channel';

const probe = (present: string[], platform: NodeJS.Platform = 'linux', env: NodeJS.ProcessEnv = {}) => ({
  exists: (file: string) => present.includes(file),
  platform,
  env,
  bundled: () => '/pw/chromium/chrome',
});

describe('resolveBrowser', () => {
  it('auto prefers the Chromium that Playwright installed', () => {
    const r = resolveBrowser('auto', probe(['/pw/chromium/chrome', '/opt/google/chrome/chrome']));
    expect(r).toEqual({ channel: undefined, executable: '/pw/chromium/chrome', name: 'Playwright Chromium' });
  });

  it('auto falls back to Google Chrome, then to Microsoft Edge', () => {
    expect(resolveBrowser('auto', probe(['/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge'])).channel).toBe('chrome');
    expect(resolveBrowser('auto', probe(['/opt/microsoft/msedge/msedge'])).channel).toBe('msedge');
  });

  it('auto reports nothing found', () => {
    const r = resolveBrowser('auto', probe([]));
    expect(r.executable).toBeNull();
    expect(missingBrowserHint(r)).toContain('pdg setup');
  });

  it('a forced channel is used even when it is missing', () => {
    const r = resolveBrowser('msedge', probe(['/pw/chromium/chrome']));
    expect(r).toEqual({ channel: 'msedge', executable: null, name: 'Microsoft Edge' });
    expect(missingBrowserHint(r)).toContain('Microsoft Edge not found');
    expect(resolveBrowser('chromium', probe([])).executable).toBeNull();
  });

  it('knows where Chrome is on macOS and Windows', () => {
    expect(channelPaths('chrome', 'darwin', {})).toEqual(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']);
    expect(channelPaths('msedge', 'win32', { 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' })).toEqual([
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ]);
  });
});
