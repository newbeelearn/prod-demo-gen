import { resolveConfig } from '../schemas/index';
import { imageDataUrl } from '../stages/llm-check';
import type { Brief, Level, Position, PromptSettings } from './brief';
import type { ChatMessage, ContentPart } from './llm';
import { renderTemplate } from './template';

export const DEFAULT_PROMPT: PromptSettings = resolveConfig({}).ai.prompt;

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

function positionSentence(position: Position): string {
  if (position === 'only') return 'This is the only scene of the demo.';
  if (position === 'first') return 'This is the first scene of the demo.';
  if (position === 'last') return 'This is the last scene of the demo.';
  return '';
}

export function systemPrompt(b: Brief, prompt: PromptSettings = b.prompt ?? DEFAULT_PROMPT): string {
  return renderTemplate(
    prompt.system,
    {
      style: b.style,
      minChars: String(b.minChars),
      maxChars: String(b.maxChars),
      examplesNote:
        prompt.examples.length > 0
          ? 'The examples below are about a different product. Never reuse their topic, product name or wording.'
          : '',
    },
    'ai.prompt.system',
  );
}

export function userVars(b: Brief, level: Level): Record<string, string> {
  const inc = includesFor(level);
  const product = [
    ...(b.title ? [`Product: ${b.title}`] : []),
    ...(b.description ? [`About: ${b.description}`] : []),
  ];
  if (product.length === 0) product.push('Product: not specified; write only about what the scene information shows.');

  const change = b.change;
  const changes =
    inc.text && change !== null && (change.added.length > 0 || change.removed.length > 0)
      ? [
          'What changed on the page during the scene:',
          ...(change.added.length > 0 ? ['Added:', ...change.added.map((l) => `+ ${l}`)] : []),
          ...(change.removed.length > 0 ? ['Removed:', ...change.removed.map((l) => `- ${l}`)] : []),
          ...(change.truncated ? ['(more changes not shown)'] : []),
        ].join('\n')
      : '';
  const sentence = positionSentence(b.position);

  return {
    product: product.join('\n'),
    background: inc.context && b.context ? `Background: ${b.context}` : '',
    previous:
      b.previous.length > 0
        ? ['Previous narration:', ...b.previous.map((p) => `- ${p.id}: ${p.narration}`)].join('\n')
        : '',
    scene: `Scene "${b.sceneId}".${sentence === '' ? '' : ' ' + sentence}`,
    goal: inc.hint && b.ai?.hint ? `Goal: ${b.ai.hint}` : '',
    notes: inc.hint && b.ai?.context ? `Notes: ${b.ai.context}` : '',
    instructions: inc.hint && b.ai?.instructions ? `Extra instructions: ${b.ai.instructions}` : '',
    steps: [
      'What the person does in this scene:',
      ...(b.steps.length === 0 ? ['(no steps)'] : b.steps.map((step, i) => `${i + 1}. ${step}`)),
    ].join('\n'),
    pageText: inc.text && b.textAfter !== null ? `Page text at the end of the scene:\n${b.textAfter}` : '',
    changes,
    facts:
      inc.facts && b.facts !== null
        ? ['Seen on the screenshots:', ...b.facts.facts.map((f) => `- ${f}`), `Change: ${b.facts.change}`].join('\n')
        : '',
    imagesNote:
      inc.images && b.images !== null
        ? 'The first image shows the page before the scene and the second image shows it after the scene.'
        : '',
    sceneId: b.sceneId,
    position: sentence,
  };
}

export function userText(b: Brief, level: Level, prompt: PromptSettings = b.prompt ?? DEFAULT_PROMPT): string {
  return renderTemplate(prompt.user, userVars(b, level), 'ai.prompt.user');
}

function userMessage(
  b: Brief,
  level: Level,
  prompt: PromptSettings,
  loadImage: (path: string) => string,
): ChatMessage {
  const text = userText(b, level, prompt);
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

export function buildNarrationMessages(
  brief: Brief,
  level: Level,
  loadImage: (path: string) => string = imageDataUrl,
): ChatMessage[] {
  const prompt = brief.prompt ?? DEFAULT_PROMPT;
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(brief, prompt) }];
  for (const example of prompt.examples) {
    messages.push(
      { role: 'user', content: example.user },
      { role: 'assistant', content: JSON.stringify({ narration: example.narration }) },
    );
  }
  messages.push(userMessage(brief, level, prompt, loadImage));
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
