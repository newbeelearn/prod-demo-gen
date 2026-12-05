import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatMigrate, migrateConfigs } from '../src/config-migrate';

function makeRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-migrate-'));
  fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
  fs.mkdirSync(path.join(root, 'demos', 'demo-b'), { recursive: true });
  return root;
}

describe('pdg config-migrate', () => {
  it('converts the global and the demo configs and deletes the .ts files', () => {
    const root = makeRoot();
    const values: Record<string, unknown> = {
      [path.join(root, 'pdg.config.ts')]: { syncOffsetMs: 70 },
      [path.join(root, 'demos', 'demo-a', 'demo.config.ts')]: {},
    };
    for (const file of Object.keys(values)) fs.writeFileSync(file, '// old\n');
    const rows = migrateConfigs(root, (file) => values[file]);
    expect(rows.map((r) => path.relative(root, r.to))).toEqual(['pdg.config.json', path.join('demos', 'demo-a', 'demo.config.json')]);
    expect(fs.readFileSync(path.join(root, 'pdg.config.json'), 'utf8')).toBe(
      '{\n  "$schema": "./pdg.config.schema.json",\n  "syncOffsetMs": 70\n}\n',
    );
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.json'), 'utf8')).toBe(
      '{\n  "$schema": "../../pdg.config.schema.json"\n}\n',
    );
    for (const file of Object.keys(values)) expect(fs.existsSync(file)).toBe(false);
    expect(formatMigrate(rows, root)).toBe('converted pdg.config.ts -> pdg.config.json\nconverted demos/demo-a/demo.config.ts -> demos/demo-a/demo.config.json');
  });

  it('changes nothing when one file cannot be converted', () => {
    const root = makeRoot();
    const good = path.join(root, 'pdg.config.ts');
    const bad = path.join(root, 'demos', 'demo-b', 'demo.config.ts');
    fs.writeFileSync(good, '// old\n');
    fs.writeFileSync(bad, '// old\n');
    const load = (file: string): unknown => (file === good ? { padMs: 500 } : { padMs: () => 500 });
    expect(() => migrateConfigs(root, load)).toThrow(/demo\.config\.ts: holds values that JSON cannot store/);
    expect(fs.existsSync(good)).toBe(true);
    expect(fs.existsSync(path.join(root, 'pdg.config.json'))).toBe(false);
  });

  it('refuses invalid settings and an existing JSON file', () => {
    const root = makeRoot();
    fs.writeFileSync(path.join(root, 'pdg.config.ts'), '// old\n');
    expect(() => migrateConfigs(root, () => ({ padMs: -5 }))).toThrow(/invalid settings/);
    fs.writeFileSync(path.join(root, 'pdg.config.json'), '{}\n');
    expect(() => migrateConfigs(root, () => ({}))).toThrow(/already exists/);
  });

  it('reports when there is nothing to convert', () => {
    const root = makeRoot();
    expect(migrateConfigs(root, () => ({}))).toEqual([]);
    expect(formatMigrate([], root)).toBe('no TypeScript config files found; nothing to convert');
  });
});