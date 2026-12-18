import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson, writeJson } from '../io';
import { loadConfig } from '../config-loader';
import { specFile } from '../project';
import { specHashOf } from '../spec-hash';
import { playwrightFailure, runPlaywright, writeRunFile } from '../runner';
import { ObserveFileSchema, type Config, type ObserveFile } from '../schemas/index';

export interface ObserveOptions {
  root?: string;
  config?: Config;
}

export function observeStage(demo: string, opts: ObserveOptions = {}): ObserveFile {
  const root = opts.root ?? process.cwd();
  const spec = specFile(demo, root);
  if (!fs.existsSync(spec)) throw new Error(`spec not found: ${spec}`);
  const config = opts.config ?? loadConfig(root, demo);

  const runFile = writeRunFile('observe', demo, config, root);
  const out = path.join(buildDir(demo, root), 'observe.json');
  fs.rmSync(out, { force: true });

  const status = runPlaywright(path.relative(root, spec), runFile, root);
  if (status !== 0) throw playwrightFailure(status, 'observe.json not written', runFile, root);
  if (!fs.existsSync(out)) {
    throw new Error('the test passed but observe.json was not written (does the test use the "demo" fixture?)');
  }
  const observed = readJson(out, ObserveFileSchema);
  const file = { ...observed, specHash: specHashOf(spec) };
  writeJson(out, ObserveFileSchema, file);
  if (file.scenes.length === 0) throw new Error('no demo.scene() calls found in the test');
  return file;
}

export function formatObserveSummary(file: ObserveFile): string {
  const lines = file.scenes.map((s, i) => {
    const before = file.states[s.before];
    const after = s.after === null ? undefined : file.states[s.after];
    const problems = [before, after].some((state) => state !== undefined && state.error !== null)
      ? '  (capture problems, see observe.json)'
      : '';
    return `  ${i + 1}. ${s.id}  ai ${s.ai !== null ? 'yes' : 'no'}  narration ${
      s.narration !== null ? 'yes' : 'no'
    }  page text ${before.textChars} -> ${after !== undefined ? after.textChars : '?'} chars${problems}`;
  });
  return [`${file.demo}: ${file.scenes.length} scenes, ${file.states.length} states captured`, ...lines].join('\n');
}
