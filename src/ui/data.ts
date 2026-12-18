import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSource, type OutlineItem } from '../ast/outline';
import { sceneListOf, type SceneEntry } from '../ast/scene-edit';
import { fileHash } from '../ast/source';
import {
  demoConfigFile,
  globalConfigFile,
  loadConfig,
  readConfigFile,
  writeConfigFile,
} from '../config-loader';
import { buildDir } from '../io';
import type { PreviewData } from '../preview';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { maskSecrets } from '../stages/config-show';
import { previewData } from '../stages/preview';
import { statusStage } from '../stages/status';
import { readOutputs, type OutputsFile } from '../stages/outputs';
import type { StageStatus } from '../pipeline/orchestrator';
import { specFile } from '../project';
import { HttpError } from './http';

export interface DemoSummary {
  name: string;
  hasSpec: boolean;
  hasConfig: boolean;
  video: string | null;
}

export interface DemoDetail {
  name: string;
  file: string;
  text: string;
  fileHash: string;
  items: OutlineItem[];
  scenes: SceneEntry[];
  parseError: string | null;
}

export interface ConfigData {
  global: Record<string, unknown> | null;
  demo: Record<string, unknown> | null;
  effective: unknown;
  error: string | null;
}

function videoOf(dir: string): string | null {
  for (const name of ['demo.mp4', 'demo.draft.mp4']) if (fs.existsSync(path.join(dir, name))) return name;
  return null;
}

export function assertDemo(root: string, demo: string): string {
  if (!SCENE_ID_PATTERN.test(demo)) throw new HttpError(400, `invalid demo name "${demo}"`);
  const file = specFile(demo, root);
  if (!fs.existsSync(path.dirname(file))) throw new HttpError(404, `demo "${demo}" not found`);
  return file;
}

export function listDemos(root: string): DemoSummary[] {
  const dir = path.join(root, 'demos');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => SCENE_ID_PATTERN.test(name) && fs.statSync(path.join(dir, name)).isDirectory())
    .sort()
    .map((name) => ({
      name,
      hasSpec: fs.existsSync(specFile(name, root)),
      hasConfig: fs.existsSync(demoConfigFile(name, root)),
      video: videoOf(buildDir(name, root)),
    }));
}

export function demoDetail(root: string, demo: string): DemoDetail {
  const file = assertDemo(root, demo);
  if (!fs.existsSync(file)) throw new HttpError(404, `demos/${demo}/${demo}.spec.ts not found`);
  const text = fs.readFileSync(file, 'utf8');
  const base = { name: demo, file: path.relative(root, file), text, fileHash: fileHash(text) };
  try {
    return { ...base, items: outlineSource(text, file).items, scenes: sceneListOf(text, file), parseError: null };
  } catch (e) {
    return { ...base, items: [], scenes: [], parseError: (e as Error).message };
  }
}

export function saveSpec(root: string, demo: string, text: string, basedOn: string): { fileHash: string } {
  const file = assertDemo(root, demo);
  const current = fs.existsSync(file) ? fileHash(fs.readFileSync(file, 'utf8')) : null;
  if (current !== basedOn) {
    throw new HttpError(409, 'the spec changed since you opened it; reload it first', { fileHash: current });
  }
  try {
    outlineSource(text, file);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  fs.writeFileSync(file, text);
  return { fileHash: fileHash(text) };
}

export function configData(root: string, demo: string | null): ConfigData {
  if (demo !== null) assertDemo(root, demo);
  try {
    return {
      global: readConfigFile(globalConfigFile(root)),
      demo: demo === null ? null : readConfigFile(demoConfigFile(demo, root)),
      effective: maskSecrets(loadConfig(root, demo ?? undefined)),
      error: null,
    };
  } catch (e) {
    return { global: null, demo: null, effective: null, error: (e as Error).message };
  }
}

export function saveConfig(root: string, scope: unknown, demo: unknown, settings: unknown): ConfigData {
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new HttpError(400, 'settings must be a JSON object');
  }
  try {
    if (scope === 'global') {
      writeConfigFile(globalConfigFile(root), 'global', settings as Record<string, unknown>);
      return configData(root, null);
    }
    if (scope === 'demo' && typeof demo === 'string') {
      assertDemo(root, demo);
      writeConfigFile(demoConfigFile(demo, root), 'demo', settings as Record<string, unknown>);
      return configData(root, demo);
    }
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  throw new HttpError(400, 'scope must be "global", or "demo" with a demo name');
}

export function statusOf(root: string, demo: string): StageStatus[] {
  const file = assertDemo(root, demo);
  if (!fs.existsSync(file)) throw new HttpError(404, `demos/${demo}/${demo}.spec.ts not found`);
  try {
    return statusStage(demo, { root });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

export function previewOf(root: string, demo: string): PreviewData | null {
  assertDemo(root, demo);
  if (!fs.existsSync(path.join(buildDir(demo, root), 'narration.json'))) return null;
  return previewData(demo, { root });
}

export function outputsOf(root: string, demo: string): OutputsFile | null {
  assertDemo(root, demo);
  return readOutputs(demo, root);
}
