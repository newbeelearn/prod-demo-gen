import { describe, it, expect } from 'vitest';
import { renderTemplate } from '../src/ai/template';

describe('renderTemplate', () => {
  it('replaces placeholders in every line', () => {
    expect(renderTemplate(['Style: {{style}}', 'From {{min}} to {{max}}.'], { style: 'calm', min: '30', max: '220' }, 'x')).toBe(
      'Style: calm\nFrom 30 to 220.',
    );
  });

  it('rejects an unknown placeholder and lists the valid ones', () => {
    expect(() => renderTemplate(['{{nope}}'], { a: '1', b: '2' }, 'ai.prompt.user')).toThrow(
      /ai\.prompt\.user: unknown placeholder \{\{nope\}\} \(use: \{\{a\}\} \{\{b\}\}\)/,
    );
  });

  it('drops lines that only hold an empty placeholder and collapses blank lines', () => {
    expect(renderTemplate(['{{a}}', '{{b}}', '', '{{c}}', '', '', '', 'end'], { a: '', b: 'B', c: 'C' }, 'x')).toBe(
      'B\n\nC\n\nend',
    );
  });

  it('removes trailing spaces, keeps text inside a line and does not scan inserted values', () => {
    expect(renderTemplate(['x   ', 'a {{v}} b'], { v: '{{v}}' }, 'x')).toBe('x\na {{v}} b');
  });
});
