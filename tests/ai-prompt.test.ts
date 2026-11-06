import { describe, it, expect } from 'vitest';
import type { Brief } from '../src/ai/brief';
import { buildNarrationMessages, estimateTokens, formatMessages, systemPrompt, userText } from '../src/ai/prompt';
import { resolveConfig } from '../src/schemas/index';

const brief: Brief = {
  sceneId: 'dates',
  position: 'middle',
  title: 'GSC Insight',
  description: 'A tool that analyses Search Console exports.',
  context: 'Dates can be compared with the previous period.',
  style: 'Friendly and concise.',
  minChars: 30,
  maxChars: 220,
  steps: ['click button "Custom Range..."', 'click button "Apply"'],
  ai: { hint: 'Pick September as the range', context: 'The range is shown on the button.', instructions: 'One sentence.' },
  textAfter: 'Report\nSeptember 2026',
  change: { added: ['September 2026'], removed: ['Last 30 days'], truncated: true },
  facts: { facts: ['A date picker is closed', 'The range button shows September'], change: 'The range changed.' },
  images: { before: '/x/before.jpg', after: '/x/after.jpg' },
  previous: [{ id: 'intro', narration: 'Welcome to the tool.' }],
};

describe('systemPrompt', () => {
  it('contains the style, the limits and the answer format, and no note about examples by default', () => {
    const text = systemPrompt(brief);
    expect(text).toContain('Style: Friendly and concise.');
    expect(text).toContain('Between 30 and 220 characters.');
    expect(text).toContain('{"narration": "<text>"}');
    expect(text).not.toContain('The examples below');
    expect(text).not.toContain('\n\n');
  });
});

describe('userText by level', () => {
  it('steps: title, previous narration and steps only', () => {
    const text = userText(brief, 'steps');
    expect(text).toContain('Product: GSC Insight');
    expect(text).toContain('- intro: Welcome to the tool.');
    expect(text).toContain('1. click button "Custom Range..."');
    for (const missing of ['Background:', 'Goal:', 'Notes:', 'Extra instructions:', 'Page text', 'What changed', 'Seen on']) {
      expect(text).not.toContain(missing);
    }
  });

  it('hint: adds the background and the scene goal, notes and instructions', () => {
    const text = userText(brief, 'hint');
    expect(text).toContain('Background: Dates can be compared with the previous period.');
    expect(text).toContain('Goal: Pick September as the range');
    expect(text).toContain('Notes: The range is shown on the button.');
    expect(text).toContain('Extra instructions: One sentence.');
    expect(text).not.toContain('Page text');
  });

  it('text: adds the page text and the changes', () => {
    const text = userText(brief, 'text');
    expect(text).toContain('Page text at the end of the scene:\nReport\nSeptember 2026');
    expect(text).toContain('Added:\n+ September 2026');
    expect(text).toContain('Removed:\n- Last 30 days');
    expect(text).toContain('(more changes not shown)');
    expect(text).not.toContain('Seen on the screenshots');
  });

  it('facts: adds what the vision model saw', () => {
    expect(userText(brief, 'facts')).toContain(
      'Seen on the screenshots:\n- A date picker is closed\n- The range button shows September\nChange: The range changed.',
    );
  });

  it('names the position of the scene and says when the product is not specified', () => {
    expect(userText({ ...brief, position: 'first' }, 'steps')).toContain('Scene "dates". This is the first scene of the demo.');
    expect(userText({ ...brief, position: 'last' }, 'steps')).toContain('This is the last scene of the demo.');
    expect(userText({ ...brief, position: 'only' }, 'steps')).toContain('This is the only scene of the demo.');
    expect(userText(brief, 'steps')).toContain('Scene "dates".\n');
    expect(userText({ ...brief, title: undefined, description: undefined }, 'steps')).toContain(
      'Product: not specified; write only about what the scene information shows.',
    );
  });
});

describe('buildNarrationMessages', () => {
  it('has only the system message and the real question by default', () => {
    const messages = buildNarrationMessages(brief, 'text');
    expect(messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(messages[1].content).toBe(userText(brief, 'text'));
  });

  it('turns configured examples into chat turns and adds the note about them', () => {
    const prompt = resolveConfig({
      ai: { prompt: { examples: [{ user: 'Product: Notes\nScene "a".', narration: 'We create a note and save it right away.' }] } },
    }).ai.prompt;
    const messages = buildNarrationMessages({ ...brief, prompt }, 'steps');
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(messages[1].content).toBe('Product: Notes\nScene "a".');
    expect(JSON.parse(messages[2].content as string)).toEqual({ narration: 'We create a note and save it right away.' });
    expect(String(messages[0].content)).toContain('The examples below are about a different product.');
  });

  it('follows a template from the config and rejects an unknown placeholder', () => {
    const custom = resolveConfig({ ai: { prompt: { user: ['Scene {{sceneId}}', '{{steps}}'] } } }).ai.prompt;
    expect(userText(brief, 'steps', custom)).toBe(
      'Scene dates\nWhat the person does in this scene:\n1. click button "Custom Range..."\n2. click button "Apply"',
    );
    const broken = resolveConfig({ ai: { prompt: { user: ['{{nope}}'] } } }).ai.prompt;
    expect(() => userText(brief, 'steps', broken)).toThrow(/unknown placeholder \{\{nope\}\}/);
  });

  it('attaches both screenshots at level images', () => {
    const messages = buildNarrationMessages(brief, 'images', (p) => `data:image/jpeg;base64,${p}`);
    const last = messages[messages.length - 1].content as { type: string; image_url?: { url: string }; text?: string }[];
    expect(last.map((p) => p.type)).toEqual(['image_url', 'image_url', 'text']);
    expect(last[0].image_url?.url).toBe('data:image/jpeg;base64,/x/before.jpg');
    expect(last[2].text).toContain('The first image shows the page before the scene');
  });
});

describe('formatMessages and estimateTokens', () => {
  it('prints roles and image markers and counts images', () => {
    const messages = buildNarrationMessages(brief, 'images', () => 'data:x');
    const text = formatMessages(messages);
    expect(text).toContain('[system]');
    expect(text).toContain('<image attached>');
    const estimate = estimateTokens(messages);
    expect(estimate.images).toBe(2);
    expect(estimate.textTokens).toBeGreaterThan(100);
  });
});
