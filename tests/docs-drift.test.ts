import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigReference, renderConfigSchema } from '../src/config-docs';

const doc = (name: string): string => fs.readFileSync(path.join(process.cwd(), 'docs', name), 'utf8');

describe('documentation drift guards', () => {
  it('docs/config-reference.md matches the settings in the code', () => {
    expect(doc('config-reference.md'), 'regenerate with: node bin/pdg.js config-docs > docs/config-reference.md').toBe(
      renderConfigReference(),
    );
  });

  it('pdg.config.schema.json matches the settings in the code', () => {
    const file = fs.readFileSync(path.join(process.cwd(), 'pdg.config.schema.json'), 'utf8');
    expect(file, 'regenerate with: node bin/pdg.js config-docs --schema > pdg.config.schema.json').toBe(renderConfigSchema());
  });

  it('docs/spec-reference.md covers every scene option and demo call', () => {
    const text = doc('spec-reference.md');
    for (const word of ['demo.scene', 'demo.wait', 'demo.end', 'caption', 'tts', 'padMs', 'offsetMs', 'narration.json']) {
      expect(text, `docs/spec-reference.md must mention ${word}`).toContain(word);
    }
  });
});
