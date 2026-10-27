import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { runPlaywright, writeRunFile } from '../runner';
import { NarrationFileSchema, type NarrationFile } from '../schemas/index';

export function collectStage(demo: string, root: string = process.cwd()): NarrationFile {
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);

  const runFile = writeRunFile('collect', demo, loadConfig(root, demo), root);
  const out = path.join(buildDir(demo, root), 'narration.json');
  fs.rmSync(out, { force: true });

  const status = runPlaywright(path.relative(root, spec), runFile, root);
  if (status !== 0) {
    throw new Error(`playwright exited with status ${status}; narration.json not written`);
  }
  if (!fs.existsSync(out)) {
    throw new Error('the test passed but narration.json was not written (does the test use the "demo" fixture?)');
  }
  const file = readJson(out, NarrationFileSchema);
  if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
  return file;
}

export function formatCollectSummary(file: NarrationFile): string {
  const lines = file.scenes.map((s, i) => {
    const detail = s.narration === null ? 'silent' : `${s.narration.length} chars`;
    return `  ${i + 1}. ${s.id} (${detail})`;
  });
  return [`${file.demo}: ${file.scenes.length} scenes`, ...lines].join('\n');
}
