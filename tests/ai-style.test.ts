import { describe, it, expect } from 'vitest';
import { resolveStyle, styleWarning } from '../src/ai/brief';
import { DEFAULT_STYLES } from '../src/schemas/prompt-defaults';
import { resolveConfig } from '../src/schemas/index';

describe('resolveStyle', () => {
  it('uses the shipped concise style and the global limits by default', () => {
    expect(resolveStyle(resolveConfig({}))).toEqual({ text: DEFAULT_STYLES.concise, minChars: 30, maxChars: 220 });
  });

  it('lets a style carry its own limits', () => {
    const config = resolveConfig({
      ai: { style: 'quick', styles: { quick: { text: 'Short.', maxChars: 90 } } },
    });
    expect(resolveStyle(config)).toEqual({ text: 'Short.', minChars: 30, maxChars: 90 });
  });

  it('uses the setting as the style text when it is not a name', () => {
    const config = resolveConfig({ ai: { style: 'Calm and clear, two sentences.' } });
    expect(resolveStyle(config).text).toBe('Calm and clear, two sentences.');
  });

  it('adds your styles to the shipped ones instead of replacing them', () => {
    const config = resolveConfig({ ai: { styles: { mine: 'My own style.' } } });
    expect(Object.keys(config.ai.styles)).toEqual(['concise', 'caption', 'explainer', 'tutorial', 'mine']);
    expect(resolveConfig({ ai: { style: 'caption' } }).ai.styles.caption).toBe(DEFAULT_STYLES.caption);
  });
});

describe('styleWarning', () => {
  it('warns about an unknown single-word style only', () => {
    expect(styleWarning(resolveConfig({ ai: { style: 'captoin' } }))).toContain('"captoin" is not a known style');
    expect(styleWarning(resolveConfig({ ai: { style: 'caption' } }))).toBeNull();
    expect(styleWarning(resolveConfig({ ai: { style: 'Calm and clear.' } }))).toBeNull();
  });
});
