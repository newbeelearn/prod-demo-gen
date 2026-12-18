// The vision check of the review sheet: does the picture at the end of a scene show what its narration says?
// A mismatch is only a warning: the person decides.
import { z } from 'zod';
import { chatJson, type ChatMessage, type LlmClient } from './llm';

export const ReviewVerdictSchema = z.object({
  fits: z.boolean(),
  problem: z.string(),
});

export type ReviewVerdict = z.infer<typeof ReviewVerdictSchema>;

const SYSTEM = [
  'You check the scenes of a narrated product demo video.',
  'You get the picture at the end of one scene and the narration spoken during that scene.',
  'Decide whether the picture shows what the narration describes. Be lenient: the narration may describe the step that led to this picture, and it does not have to mention everything on screen.',
  'It does not fit only when the narration claims something the picture contradicts or clearly does not show (another page, an error, a value that differs, an empty result).',
  'Answer with a JSON object: {"fits": true or false, "problem": one short sentence on what does not match, or "" when it fits}.',
].join('\n');

export function reviewMessages(narration: string, imageUrl: string, product: string | undefined): ChatMessage[] {
  const about = product === undefined || product === '' ? '' : `The product: ${product}\n`;
  return [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: [
        { type: 'text', text: `${about}Narration of the scene: ${JSON.stringify(narration)}\nDoes the picture fit it?` },
        { type: 'image_url', image_url: { url: imageUrl } },
      ],
    },
  ];
}

export async function checkScene(
  client: LlmClient,
  input: { narration: string; imageUrl: string; product?: string; retries?: number; maxTokens?: number },
): Promise<ReviewVerdict> {
  const result = await chatJson(client, {
    messages: reviewMessages(input.narration, input.imageUrl, input.product),
    schema: ReviewVerdictSchema,
    name: 'review',
    retries: input.retries,
    maxTokens: input.maxTokens,
    settingsPath: 'ai.vision',
  });
  const v = result.value;
  return { fits: v.fits, problem: v.fits ? '' : v.problem.trim() || 'the picture does not fit the narration' };
}
