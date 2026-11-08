import { describe, it, expect } from 'vitest';
import { configWarnings, limitWarning } from '../src/ai/brief';
import { resolveConfig } from '../src/schemas/index';

describe('limitWarning', () => {
  it('warns when the narration limit is above 1000 characters, from ai.maxChars or from the style', () => {
    expect(limitWarning(resolveConfig({}))).toBeNull();
    expect(limitWarning(resolveConfig({ ai: { maxChars: 1000 } }))).toBeNull();
    expect(limitWarning(resolveConfig({ ai: { maxChars: 16384 } }))).toContain('16384 characters');
    expect(limitWarning(resolveConfig({ ai: { maxChars: 16384 } }))).toContain('ai.narration.maxTokens');
    const viaStyle = resolveConfig({ ai: { style: 'long', styles: { long: { text: 'Long.', maxChars: 5000 } } } });
    expect(limitWarning(viaStyle)).toContain('5000 characters');
    expect(configWarnings(resolveConfig({ ai: { title: 'GSC', maxChars: 16384 } }))).toHaveLength(1);
  });
});
