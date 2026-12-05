import { describe, it, expect } from 'vitest';
import { CONFIG_DOCS, configLeafPaths, renderConfigReference, renderConfigSchema } from '../src/config-docs';

interface Node {
  description?: string;
  properties?: Record<string, Node>;
}

function nodeAt(schema: Node, path: string): Node | undefined {
  let node: Node | undefined = schema;
  for (const part of path.split('.')) node = node?.properties?.[part];
  return node;
}

describe('settings documentation', () => {
  it('has exactly one single-line description per setting (no missing, no stale)', () => {
    expect(Object.keys(CONFIG_DOCS).sort()).toEqual(configLeafPaths().sort());
    for (const doc of Object.values(CONFIG_DOCS)) expect(doc).not.toContain('\n');
  });

  it('the JSON schema carries the description of every setting', () => {
    const schema = JSON.parse(renderConfigSchema()) as Node;
    for (const path of configLeafPaths()) {
      if (path.startsWith('ai.styles.')) continue;
      expect(nodeAt(schema, path)?.description, path).toBe(CONFIG_DOCS[path]);
    }
  });

  it('the JSON schema allows the $schema key and gives defaults', () => {
    const schema = JSON.parse(renderConfigSchema()) as { properties: Record<string, { type?: string; default?: unknown }> };
    expect(schema.properties.$schema.type).toBe('string');
    expect(schema.properties.padMs.default).toBe(400);
  });

  it('the reference table lists defaults and descriptions', () => {
    const text = renderConfigReference();
    expect(text).toContain('| `video.fps` | `30` | frames per second of the recording and of the final video |');
    expect(text).toContain('| `tts.apiKey` | (none) |');
    expect(text).toContain('| `pronunciations` | `{}` |');
    expect(text).toContain("| `ai.narration.model` | `'local'` |");
  });
});