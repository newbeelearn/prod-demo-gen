import { describe, it, expect } from 'vitest';
import {
  CONFIG_DOCS,
  EXTRA_SETTINGS,
  configLeafPaths,
  renderConfigReference,
  renderConfigTemplate,
} from '../src/config-docs';
import { resolveConfig } from '../src/schemas/index';

describe('settings documentation', () => {
  it('has exactly one single-line description per setting (no missing, no stale)', () => {
    expect(Object.keys(CONFIG_DOCS).sort()).toEqual(configLeafPaths().sort());
    for (const doc of Object.values(CONFIG_DOCS)) expect(doc).not.toContain('\n');
  });

  it('the template, once uncommented, resolves to the default config', () => {
    const text = renderConfigTemplate('demo');
    const start = text.indexOf('defineConfig({\n') + 'defineConfig({\n'.length;
    const end = text.lastIndexOf('\n});');
    const body = text
      .slice(start, end)
      .split('\n')
      .map((line) => line.replace(/^(\s*)\/\/ ?/, '$1'))
      .join('\n');
    const object = new Function(`return ({\n${body}\n});`)();

    const expected = JSON.parse(JSON.stringify(resolveConfig({})));
    for (const extra of EXTRA_SETTINGS) {
      const parts = extra.path.split('.');
      let node = expected;
      for (const part of parts.slice(0, -1)) node = node[part];
      node[parts[parts.length - 1]] = extra.value;
    }
    expect(resolveConfig(object)).toEqual(expected);
  });

  it('the global template imports from the repository root', () => {
    expect(renderConfigTemplate('global')).toContain("import { defineConfig } from './src/schemas/index';");
    expect(renderConfigTemplate('demo')).toContain("import { defineConfig } from '../../src/schemas/index';");
  });

  it('the reference table lists defaults and descriptions', () => {
    const text = renderConfigReference();
    expect(text).toContain('| `video.fps` | `30` | frames per second of the recording and of the final video |');
    expect(text).toContain('| `tts.apiKey` | (none) |');
    expect(text).toContain('| `pronunciations` | `{}` |');
    expect(text).toContain("| `ai.narration.model` | `'local'` |");
  });
});
