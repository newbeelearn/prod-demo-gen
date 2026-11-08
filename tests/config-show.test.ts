import { describe, it, expect } from 'vitest';
import { maskSecrets, showConfig } from '../src/stages/config-show';
import { resolveConfig } from '../src/schemas/index';

describe('showConfig', () => {
  it('masks API keys at every depth', () => {
    const config = resolveConfig({ tts: { apiKey: 'secret-1' }, ai: { narration: { apiKey: 'secret-2' } } });
    const text = showConfig({ config });
    expect(text).not.toContain('secret-1');
    expect(text).not.toContain('secret-2');
    expect(JSON.parse(text).ai.narration.apiKey).toBe('***');
    expect(JSON.parse(text).tts.apiKey).toBe('***');
    expect(maskSecrets({ a: [{ apiKey: 'x', other: 'y' }] })).toEqual({ a: [{ apiKey: '***', other: 'y' }] });
  });

  it('prints only the requested section', () => {
    const config = resolveConfig({ ai: { narration: { maxTokens: 2048, extra: { chat_template_kwargs: { enable_thinking: false } } } } });
    const section = JSON.parse(showConfig({ config, section: 'ai.narration' }));
    expect(section.maxTokens).toBe(2048);
    expect(section.extra).toEqual({ chat_template_kwargs: { enable_thinking: false } });
    expect(JSON.parse(showConfig({ config, section: 'ai.narration.maxTokens' }))).toBe(2048);
  });

  it('rejects an unknown section', () => {
    expect(() => showConfig({ config: resolveConfig({}), section: 'ai.nope' })).toThrow(/no such setting: ai\.nope/);
  });
});
