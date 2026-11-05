import { describe, it, expect } from 'vitest';
import { productWarning, type Brief } from '../src/ai/brief';
import { buildNarrationMessages, systemPrompt, userText } from '../src/ai/prompt';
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

describe('example isolation', () => {
  it('the system prompt says that the examples are about a different product', () => {
    expect(systemPrompt(brief)).toContain('The examples below are about a different product.');
  });

  it('every example turn is labelled', () => {
    const messages = buildNarrationMessages(brief, 'steps');
    for (const index of [1, 3]) {
      expect(String(messages[index].content)).toMatch(/^Example \(a different product, only to show the format and the length\):\n\n/);
    }
    expect(String(messages[5].content)).not.toContain('Example (');
  });

  it('says so when the product is not specified', () => {
    expect(userText(brief, 'steps')).toContain('Product: not specified; write only about what the scene information shows.');
    expect(userText({ ...brief, title: 'GSC Insight' }, 'steps')).not.toContain('not specified');
  });
});

describe('productWarning', () => {
  it('warns only when neither title nor description is set', () => {
    expect(productWarning(resolveConfig({}))).toContain('ai.title and ai.description are not set');
    expect(productWarning(resolveConfig({ ai: { title: 'GSC' } }))).toBeNull();
    expect(productWarning(resolveConfig({ ai: { description: 'A tool' } }))).toBeNull();
  });
});
