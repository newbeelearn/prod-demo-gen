import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readJson } from '../src/io';
import { NarrationFileSchema } from '../src/schemas/index';

const root = process.cwd();
const buildDir = path.join(root, '.build', 'sample-site');
const narrationPath = path.join(buildDir, 'narration.json');

describe('collect end to end', () => {
  it('pdg collect writes narration.json for the sample demo', () => {
    fs.rmSync(buildDir, { recursive: true, force: true });
    const r = spawnSync('node', ['bin/pdg.js', 'collect', 'sample-site'], { cwd: root, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const f = readJson(narrationPath, NarrationFileSchema);
    expect(f.scenes.map((s) => s.id)).toEqual(['open-page', 'framed-widget', 'wrap-up']);
    expect(f.scenes[1].caption).toBe('Works inside an iframe too.');
    expect(f.scenes[2].narration).toBeNull();
  }, 120_000);

  it('the same spec passes as a normal test in off mode and writes no narration', () => {
    fs.rmSync(buildDir, { recursive: true, force: true });
    const env = { ...process.env };
    delete env.PDG_RUN;
    const r = spawnSync('npx', ['playwright', 'test', 'demos/sample-site/sample-site.spec.ts'], {
      cwd: root,
      encoding: 'utf8',
      env,
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(fs.existsSync(narrationPath)).toBe(false);
  }, 120_000);
});