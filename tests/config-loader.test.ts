import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { demoConfigFile, globalConfigFile, loadConfig, writeConfigFile } from '../src/config-loader';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-config-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  return root;
}

describe('JSON config files', () => {
  it('uses the defaults when there are no config files', () => {
    expect(loadConfig(makeRoot(), 'demo-a').padMs).toBe(400);
  });

  it('merges the demo config over the global config and ignores $schema', () => {
    const root = makeRoot();
    fs.writeFileSync(globalConfigFile(root), JSON.stringify({ $schema: './pdg.config.schema.json', padMs: 500, video: { fps: 25 } }));
    fs.writeFileSync(demoConfigFile('demo-a', root), JSON.stringify({ $schema: '../../pdg.config.schema.json', video: { width: 1920 } }));
    const config = loadConfig(root, 'demo-a');
    expect(config.padMs).toBe(500);
    expect(config.video).toEqual({ width: 1920, height: 800, fps: 25 });
    expect(loadConfig(root).video.width).toBe(1280);
  });

  it('names the file and the setting when a value is invalid', () => {
    const root = makeRoot();
    fs.writeFileSync(demoConfigFile('demo-a', root), JSON.stringify({ padMs: -1 }));
    expect(() => loadConfig(root, 'demo-a')).toThrow(/demo\.config\.json: invalid settings \(padMs: /);
  });

  it('names the file when the JSON is broken', () => {
    const root = makeRoot();
    fs.writeFileSync(globalConfigFile(root), '{ padMs: 500 }');
    expect(() => loadConfig(root)).toThrow(/pdg\.config\.json: cannot read JSON/);
  });

  it('refuses old TypeScript config files and names the migration command', () => {
    const root = makeRoot();
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.ts'), 'export default {};\n');
    expect(() => loadConfig(root, 'demo-a')).toThrow(/demo\.config\.ts is no longer read.*pdg config-migrate/);
    fs.writeFileSync(path.join(root, 'pdg.config.ts'), 'export default {};\n');
    expect(() => loadConfig(root)).toThrow(/pdg\.config\.ts is no longer read/);
  });

  it('writeConfigFile puts $schema first and refuses invalid settings', () => {
    const root = makeRoot();
    const file = demoConfigFile('demo-a', root);
    writeConfigFile(file, 'demo', { padMs: 600, $schema: 'old' });
    expect(fs.readFileSync(file, 'utf8')).toBe('{\n  "$schema": "../../pdg.config.schema.json",\n  "padMs": 600\n}\n');
    expect(() => writeConfigFile(file, 'demo', { padMs: 'slow' })).toThrow(/invalid settings/);
    expect(loadConfig(root, 'demo-a').padMs).toBe(600);
  });
});