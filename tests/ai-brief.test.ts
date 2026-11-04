import { describe, it, expect } from 'vitest';
import { assembleBrief, positionOf, type SceneEvidence } from '../src/ai/brief';
import { resolveConfig } from '../src/schemas/index';

const scene: SceneEvidence = {
  id: 'dates',
  steps: ['click button "Apply"'],
  ai: { hint: 'Apply the date range' },
  textBefore: 'Report\nLast 30 days',
  textAfter: 'Report\nSeptember',
  images: null,
};

const previous = [
  { id: 'a', narration: 'First.' },
  { id: 'b', narration: 'Second.' },
  { id: 'c', narration: 'Third.' },
];

describe('positionOf', () => {
  it('names the position of a scene', () => {
    expect(positionOf(0, 1)).toBe('only');
    expect(positionOf(0, 3)).toBe('first');
    expect(positionOf(1, 3)).toBe('middle');
    expect(positionOf(2, 3)).toBe('last');
  });
});

describe('assembleBrief', () => {
  it('copies the global settings, the steps and the ai option', () => {
    const config = resolveConfig({ ai: { title: 'GSC', description: 'A tool', context: 'Facts', minChars: 20, maxChars: 100 } });
    const brief = assembleBrief(config, scene, 1, 3, []);
    expect(brief).toMatchObject({
      sceneId: 'dates',
      position: 'middle',
      title: 'GSC',
      description: 'A tool',
      context: 'Facts',
      minChars: 20,
      maxChars: 100,
      steps: ['click button "Apply"'],
      ai: { hint: 'Apply the date range' },
      facts: null,
    });
    expect(brief.change).toEqual({ added: ['September'], removed: ['Last 30 days'], truncated: false });
  });

  it('trims the page text and keeps only the last previous narrations', () => {
    const config = resolveConfig({ ai: { brief: { maxTextChars: 10, previousScenes: 2 } } });
    const brief = assembleBrief(config, { ...scene, textAfter: 'Report\nSeptember 2026' }, 0, 2, previous);
    expect(brief.textAfter).toBe('Report\n[...]');
    expect(brief.previous.map((p) => p.id)).toEqual(['b', 'c']);
  });

  it('keeps no previous narrations when previousScenes is 0 and no change without texts', () => {
    const config = resolveConfig({ ai: { brief: { previousScenes: 0 } } });
    const brief = assembleBrief(config, { ...scene, textBefore: null }, 0, 1, previous);
    expect(brief.previous).toEqual([]);
    expect(brief.change).toBeNull();
    expect(brief.position).toBe('only');
  });
});
