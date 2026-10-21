import { SCENE_ID_PATTERN, type NarrationFile, type NarrationScene } from '../schemas/index';
import type { SceneOptions } from './types';

export class SceneCollector {
  private readonly demo: string;
  private readonly scenes: NarrationScene[] = [];

  constructor(demo: string) {
    this.demo = demo;
  }

  add(id: string, narration?: string | null, opts: SceneOptions = {}): void {
    if (!SCENE_ID_PATTERN.test(id)) {
      throw new Error(`demo.scene: invalid id "${id}" (use kebab-case, e.g. "load-data")`);
    }
    if (this.scenes.some((s) => s.id === id)) {
      throw new Error(`demo.scene: duplicate id "${id}"`);
    }
    if (narration !== undefined && narration !== null && narration.trim() === '') {
      throw new Error(`demo.scene "${id}": narration must be non-empty text, or omitted/null for a silent scene`);
    }
    for (const key of ['caption', 'tts'] as const) {
      const value = opts[key];
      if (value !== undefined && value.trim() === '') {
        throw new Error(`demo.scene "${id}": ${key} must be non-empty text when given`);
      }
    }
    for (const key of ['padMs', 'offsetMs'] as const) {
      const value = opts[key];
      if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
        throw new Error(`demo.scene "${id}": ${key} must be a non-negative integer`);
      }
    }
    this.scenes.push({
      id,
      order: this.scenes.length,
      narration: narration ?? null,
      caption: opts.caption ?? null,
      tts: opts.tts ?? null,
      padMs: opts.padMs ?? null,
      offsetMs: opts.offsetMs ?? 0,
    });
  }

  toFile(): NarrationFile {
    return { version: 1, demo: this.demo, scenes: this.scenes.map((s) => ({ ...s })) };
  }
}