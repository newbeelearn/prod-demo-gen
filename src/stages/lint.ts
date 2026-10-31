import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildDir, readJson } from '../io';
import { loadConfig } from '../config-loader';
import { lintAudio, lintNarration, lintRecording, type LintIssue } from '../lint';
import { outlineSpec } from '../ast/outline';
import { specFile } from '../project';
import { DurationsFileSchema, NarrationFileSchema, TimelineFileSchema, type Config } from '../schemas/index';

export interface LintOptions {
  root?: string;
  config?: Config;
  textOnly?: boolean;
}

export function specIssues(demo: string, root: string = process.cwd()): LintIssue[] {
  const file = specFile(demo, root);
  if (!fs.existsSync(file)) return [];
  try {
    return outlineSpec(file)
      .items.filter((item) => item.warning !== undefined)
      .map(
        (item): LintIssue => ({ code: 'missing-await', scene: `line ${item.line}`, message: item.warning as string }),
      );
  } catch {
    return [];
  }
}

export function lintDemo(demo: string, opts: LintOptions = {}): LintIssue[] {
  const root = opts.root ?? process.cwd();
  const dir = buildDir(demo, root);
  const narrationPath = path.join(dir, 'narration.json');
  if (!fs.existsSync(narrationPath)) {
    throw new Error(`${narrationPath} not found; run "pdg collect ${demo}" first`);
  }
  const narration = readJson(narrationPath, NarrationFileSchema);
  const config = opts.config ?? loadConfig(root, demo);
  const issues = lintNarration(narration, config);
  issues.push(...specIssues(demo, root));
  if (opts.textOnly) return issues;

  const durationsPath = path.join(dir, 'durations.json');
  if (fs.existsSync(durationsPath)) {
    issues.push(...lintAudio(narration, readJson(durationsPath, DurationsFileSchema), config));
  }
  const timelinePath = path.join(dir, 'timeline.json');
  if (fs.existsSync(timelinePath)) {
    issues.push(...lintRecording(readJson(timelinePath, TimelineFileSchema), config));
  }
  return issues;
}

export function formatLint(issues: LintIssue[]): string {
  if (issues.length === 0) return 'lint: no issues';
  return [
    ...issues.map((i) => `warning [${i.code}] ${i.scene}: ${i.message}`),
    `lint: ${issues.length} warning${issues.length === 1 ? '' : 's'}`,
  ].join('\n');
}
