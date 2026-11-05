import { imageDataUrl } from '../stages/llm-check';
import type { Brief, Level, Position } from './brief';
import type { ChatMessage, ContentPart } from './llm';

export const EXAMPLE_TOPIC_WORDS = ['notes', 'note', 'groceries', 'grocery', 'milk', 'eggs', 'bread', 'meeting'];

interface Includes {
  context: boolean;
  hint: boolean;
  text: boolean;
  facts: boolean;
  images: boolean;
}

export function includesFor(level: Level): Includes {
  return {
    context: level !== 'steps',
    hint: level !== 'steps',
    text: level === 'text' || level === 'facts' || level === 'images',
    facts: level === 'facts',
    images: level === 'images',
  };
}

export function systemPrompt(b: Brief): string {
  return [
    'You write the spoken narration for a product demo video, one scene at a time.',
    'Rules:',
    `- Style: ${b.style}`,
    `- Between ${b.minChars} and ${b.maxChars} characters.`,
    '- Plain text in one paragraph: no markdown, no lists, no emoji, no quotation marks around the text.',
    '- Say what the viewer sees and why it matters. Do not read button labels out one by one and never mention selectors, code or element names.',
    '- Use only what the scene information shows. Do not invent features, numbers or results.',
    '- Continue naturally from the previous narration; do not repeat it and do not greet again unless this is the first scene.',
    '- The examples below are about a different product. Never reuse their topic, product name or wording.',
    'Answer with a JSON object: {"narration": "<text>"}',
  ].join('\n');
}

function positionSentence(position: Position): string {
  if (position === 'only') return 'This is the only scene of the demo.';
  if (position === 'first') return 'This is the first scene of the demo.';
  if (position === 'last') return 'This is the last scene of the demo.';
  return '';
}

export function userText(b: Brief, level: Level): string {
  const inc = includesFor(level);
  const lines: string[] = [];
  if (b.title) lines.push(`Product: ${b.title}`);
  if (b.description) lines.push(`About: ${b.description}`);
  if (!b.title && !b.description) lines.push('Product: not specified; write only about what the scene information shows.');
  if (inc.context && b.context) lines.push(`Background: ${b.context}`);
  if (b.previous.length > 0) {
    lines.push('', 'Previous narration:');
    for (const p of b.previous) lines.push(`- ${p.id}: ${p.narration}`);
  }
  const sentence = positionSentence(b.position);
  lines.push('', `Scene "${b.sceneId}".${sentence === '' ? '' : ' ' + sentence}`);
  if (inc.hint && b.ai?.hint) lines.push(`Goal: ${b.ai.hint}`);
  if (inc.hint && b.ai?.context) lines.push(`Notes: ${b.ai.context}`);
  if (inc.hint && b.ai?.instructions) lines.push(`Extra instructions: ${b.ai.instructions}`);

  lines.push('', 'What the person does in this scene:');
  if (b.steps.length === 0) lines.push('(no steps)');
  else b.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));

  if (inc.text && b.textAfter !== null) lines.push('', 'Page text at the end of the scene:', b.textAfter);
  if (inc.text && b.change !== null && (b.change.added.length > 0 || b.change.removed.length > 0)) {
    lines.push('', 'What changed on the page during the scene:');
    if (b.change.added.length > 0) lines.push('Added:', ...b.change.added.map((l) => `+ ${l}`));
    if (b.change.removed.length > 0) lines.push('Removed:', ...b.change.removed.map((l) => `- ${l}`));
    if (b.change.truncated) lines.push('(more changes not shown)');
  }
  if (inc.facts && b.facts !== null) {
    lines.push('', 'Seen on the screenshots:', ...b.facts.facts.map((f) => `- ${f}`), `Change: ${b.facts.change}`);
  }
  if (inc.images && b.images !== null) {
    lines.push('', 'The first image shows the page before the scene and the second image shows it after the scene.');
  }
  lines.push('', `Write the narration for scene "${b.sceneId}".`);
  return lines.join('\n');
}

function userMessage(b: Brief, level: Level, loadImage: (path: string) => string): ChatMessage {
  const text = userText(b, level);
  if (includesFor(level).images && b.images !== null) {
    const parts: ContentPart[] = [
      { type: 'image_url', image_url: { url: loadImage(b.images.before) } },
      { type: 'image_url', image_url: { url: loadImage(b.images.after) } },
      { type: 'text', text },
    ];
    return { role: 'user', content: parts };
  }
  return { role: 'user', content: text };
}

function exampleBriefs(b: Brief): { brief: Brief; narration: string }[] {
  const base = {
    title: 'Notes',
    description: 'A simple note-taking web app.',
    context: undefined,
    style: b.style,
    minChars: b.minChars,
    maxChars: b.maxChars,
    facts: null,
    images: null,
  };
  const first: Brief = {
    ...base,
    sceneId: 'create-note',
    position: 'first',
    steps: ['click button "New note"', 'fill textbox "Title" with "Groceries"', 'click button "Save"'],
    ai: { hint: 'Create a first note and save it' },
    textAfter: 'Notes\nGroceries\nMilk, eggs, bread\nJust now',
    change: { added: ['Groceries', 'Milk, eggs, bread', 'Just now'], removed: ['No notes yet'], truncated: false },
    previous: [],
  };
  const firstNarration =
    'Let us start by creating a note. We give it a title and some text, save it, and it appears in the list straight away.';
  const last: Brief = {
    ...base,
    sceneId: 'search',
    position: 'last',
    steps: ['click field "Search notes"', 'fill field "Search notes" with "Gro"'],
    ai: { hint: 'Use the search box to find a note' },
    textAfter: 'Notes\nGroceries',
    change: { added: [], removed: ['Meeting notes', 'Reading list'], truncated: false },
    previous: [{ id: 'create-note', narration: firstNarration }],
  };
  const lastNarration =
    'Once the list grows, search helps. Typing a few letters filters the list down to the matching notes.';
  return [
    { brief: first, narration: firstNarration },
    { brief: last, narration: lastNarration },
  ];
}

export function buildNarrationMessages(
  brief: Brief,
  level: Level,
  loadImage: (path: string) => string = imageDataUrl,
): ChatMessage[] {
  const exampleLevel: Level = level === 'images' ? 'text' : level;
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(brief) }];
  for (const example of exampleBriefs(brief)) {
    messages.push(
      {
        role: 'user',
        content: `Example (a different product, only to show the format and the length):
\n${userText(example.brief, exampleLevel)}`,
      },
      { role: 'assistant', content: JSON.stringify({ narration: example.narration }) },
    );
  }
  messages.push(userMessage(brief, level, loadImage));
  return messages;
}

export function formatMessages(messages: ChatMessage[]): string {
  return messages
    .map((m) => {
      const body =
        typeof m.content === 'string'
          ? m.content
          : m.content
              .map((p) => (p.type === 'text' ? p.text : p.type === 'image_url' ? '<image attached>' : '<audio attached>'))
              .join('\n');
      return `[${m.role}]\n${body}`;
    })
    .join('\n\n');
}

export function estimateTokens(messages: ChatMessage[]): { textTokens: number; images: number } {
  let chars = 0;
  let images = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') {
      chars += m.content.length;
      continue;
    }
    for (const part of m.content) {
      if (part.type === 'text') chars += part.text.length;
      else images += 1;
    }
  }
  return { textTokens: Math.ceil(chars / 4), images };
}
