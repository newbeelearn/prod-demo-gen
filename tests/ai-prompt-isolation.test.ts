import { describe, it, expect } from 'vitest';
import { configWarnings, productWarning, type Brief } from '../src/ai/brief';
import { userText } from '../src/ai/prompt';
import { resolveConfig } from '../src/schemas/index';

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: undefined,
  description: undefined,
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Apply"'],
  ai: null,
  textAfter: null,
  change: null,
  facts: null,
  images: null,
  previous: [],
};

describe('product context', () => {
  it('the scene message says so when the product is not specified', () => {
    expect(userText(brief, 'steps')).toContain('Product: not specified; write only about what the scene information shows.');
    expect(userText({ ...brief, title: 'GSC Insight' }, 'steps')).not.toContain('not specified');
  });

  it('productWarning warns only when neither title nor description is set', () => {
    expect(productWarning(resolveConfig({}))).toContain('ai.title and ai.description are not set');
    expect(productWarning(resolveConfig({ ai: { title: 'GSC' } }))).toBeNull();
    expect(productWarning(resolveConfig({ ai: { description: 'A tool' } }))).toBeNull();
  });

  it('configWarnings collects the product and the style warning', () => {
    expect(configWarnings(resolveConfig({ ai: { title: 'GSC', style: 'captoin' } }))).toHaveLength(1);
    expect(configWarnings(resolveConfig({ ai: { style: 'captoin' } }))).toHaveLength(2);
    expect(configWarnings(resolveConfig({ ai: { title: 'GSC' } }))).toEqual([]);
  });
});
