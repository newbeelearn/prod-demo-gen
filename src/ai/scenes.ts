import * as fs from 'node:fs';
import * as path from 'node:path';
import { outlineSource } from '../ast/outline';
import { buildDir, readJson } from '../io';
import { specFile } from '../project';
import { ObserveFileSchema, type ObserveState } from '../schemas/index';
import type { SceneEvidence } from './brief';

export interface SceneSteps {
  id: string;
  steps: string[];
}

export interface EvalScene extends SceneEvidence {
  reference: string | null;
}

export function extractSceneSteps(source: string, label: string): SceneSteps[] {
  const { items } = outlineSource(source, label);
  const scenes: SceneSteps[] = [];
  let current: SceneSteps | null = null;
  for (const item of items) {
    if (item.kind === 'marker') {
      current = { id: item.markerId as string, steps: [] };
      scenes.push(current);
      continue;
    }
    if (current === null) continue;
    if (/^(await\s+)?demo\.(scene|wait|end)\b/.test(item.text)) continue;
    if (/^await\s+expect\(/.test(item.text)) continue;
    current.steps.push(item.summary);
  }
  return scenes;
}

export function loadDemoEvidence(demo: string, root: string): EvalScene[] {
  const dir = buildDir(demo, root);
  const observePath = path.join(dir, 'observe.json');
  if (!fs.existsSync(observePath)) {
    throw new Error(`${observePath} not found; run "pdg observe ${demo}" first`);
  }
  const observe = readJson(observePath, ObserveFileSchema);
  const spec = specFile(demo, root);
  const steps = new Map(extractSceneSteps(fs.readFileSync(spec, 'utf8'), spec).map((s) => [s.id, s.steps]));

  const readText = (state: ObserveState | undefined): string | null => {
    if (state === undefined || state.text === null) return null;
    const file = path.join(dir, state.text);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  };
  const imagePath = (state: ObserveState | undefined): string | null => {
    if (state === undefined || state.screenshot === null) return null;
    const file = path.join(dir, state.screenshot);
    return fs.existsSync(file) ? file : null;
  };

  return observe.scenes.map((scene) => {
    const before = observe.states[scene.before];
    const after = scene.after === null ? undefined : observe.states[scene.after];
    const imageBefore = imagePath(before);
    const imageAfter = imagePath(after);
    return {
      id: scene.id,
      steps: steps.get(scene.id) ?? [],
      ai: scene.ai,
      textBefore: readText(before),
      textAfter: readText(after),
      images: imageBefore !== null && imageAfter !== null ? { before: imageBefore, after: imageAfter } : null,
      reference: scene.narration,
    };
  });
}
