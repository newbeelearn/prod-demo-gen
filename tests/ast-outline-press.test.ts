import { describe, it, expect } from 'vitest';
import { summarize } from '../src/ast/outline';

describe('summarize press', () => {
  it('names the key that is pressed, and falls back when there is none to read', () => {
    expect(summarize("await app.getByRole('textbox', { name: 'Search Pages...' }).press('Enter');")).toBe(
      'press Enter in textbox "Search Pages..."',
    );
    expect(summarize("await page.getByLabel('Email').press('Control+a');")).toBe('press Control+a in field "Email"');
    expect(summarize("await page.getByLabel('Email').press(key);")).toBe('press a key in field "Email"');
  });
});
