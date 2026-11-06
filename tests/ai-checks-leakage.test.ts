import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { exampleVocabulary, softProblems } from '../src/ai/checks';

const brief: Brief = {
  sceneId: 'grouping',
  position: 'middle',
  title: undefined,
  description: undefined,
  context: undefined,
  style: 'Friendly.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Day"', 'click button "Week"'],
  ai: { hint: 'Switch the grouping between days and weeks' },
  textAfter: null,
  change: null,
  facts: null,
  images: null,
  previous: [],
};

const TEXT = 'We organize your notes by time and switch between days and weeks.';
const MESSAGE = 'mentions "notes", which comes from the prompt examples and not from this scene';

describe('exampleVocabulary', () => {
  it('takes the content words of the Product lines of the examples', () => {
    expect(
      exampleVocabulary([
        { user: 'Product: Notes app\nAbout: A simple note-taking web app.\nScene "a".' },
        { user: 'Product: Notes app\nScene "b".' },
      ]),
    ).toEqual(['notes', 'app']);
    expect(exampleVocabulary([])).toEqual([]);
  });
});

describe('words that come from the examples', () => {
  it('are flagged when the scene information does not contain them', () => {
    expect(softProblems(TEXT, brief, ['notes'])).toContain(MESSAGE);
  });

  it('are not flagged without examples or when the product itself is about them', () => {
    expect(softProblems(TEXT, brief)).not.toContain(MESSAGE);
    expect(softProblems(TEXT, { ...brief, title: 'Notes' }, ['notes'])).not.toContain(MESSAGE);
  });
});
