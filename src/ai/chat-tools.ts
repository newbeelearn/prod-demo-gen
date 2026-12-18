import type { ToolDefinition } from './llm';

// The tools of the phase 2 chat, at scene level. The tool check measures them before the chat is built,
// so the chat (phase 2, step 3) uses exactly these names and parameters.

const scene = { type: 'string', description: 'the scene id, as listed in the demo (kebab-case)' };
const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render', 'outputs'];

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolDefinition {
  return { name, description, parameters: { type: 'object', properties, required, additionalProperties: false } };
}

export const CHAT_TOOLS: ToolDefinition[] = [
  tool('list_scenes', 'List the scenes of the demo with their narration, caption and pauses.', {}, []),
  tool('show_scene', 'Show one scene: its narration, caption, spoken text, pauses, AI hint and recorded steps.', { scene }, ['scene']),
  tool(
    'set_narration',
    'Replace the narration of a scene with exactly the given text. Use it when the user dictates the new text.',
    { scene, narration: { type: 'string', description: 'the new narration, word for word' } },
    ['scene', 'narration'],
  ),
  tool(
    'rewrite_narration',
    'Let the narration model write a new narration for a scene, following an instruction (shorter, friendlier, mention a feature, ...).',
    { scene, instruction: { type: 'string', description: 'what to change, in the words of the user' } },
    ['scene', 'instruction'],
  ),
  tool(
    'set_caption',
    'Set the on-screen caption of a scene to exactly the given text; the spoken narration and its audio stay as they are.',
    { scene, caption: { type: 'string', description: 'the caption, word for word' } },
    ['scene', 'caption'],
  ),
  tool(
    'write_caption',
    'Let the model write an on-screen caption for a scene, following an instruction; the narration and its audio stay as they are.',
    { scene, instruction: { type: 'string', description: 'what the caption should be like' } },
    ['scene', 'instruction'],
  ),
  tool(
    'set_pause',
    'Set the pause after the narration of a scene ends.',
    { scene, padMs: { type: 'integer', minimum: 0, description: 'pause in milliseconds' } },
    ['scene', 'padMs'],
  ),
  tool(
    'reauthor_scene',
    'Record the steps of an existing scene again: the browser is brought to the start of the scene, then the model operates the page toward the goal. Replaces only the steps of that scene.',
    { scene, goal: { type: 'string', description: 'what the scene must show, including its end state' } },
    ['scene', 'goal'],
  ),
  tool(
    'add_scene',
    'Record a new scene: the model operates the page toward the goal, starting where the given scene ends (or at the end of the demo).',
    {
      goal: { type: 'string', description: 'what the new scene must show, including its end state' },
      after: { type: 'string', description: 'the scene id after which the new scene goes; omit for the end of the demo' },
    },
    ['goal'],
  ),
  tool('remove_scene', 'Remove the marker of a scene; its steps join the scene before it.', { scene }, ['scene']),
  tool(
    'run_demo',
    'Run the pipeline that makes the video: collect, synthesize (speech), record, captions, audio, render. Stages that are up to date are skipped. Give "to" to stop early.',
    {
      draft: { type: 'boolean', description: 'true for a quick low-resolution draft, false for the final video' },
      from: { type: 'string', enum: STAGES, description: 'run this stage again even if it is up to date, and the stages after it' },
      to: { type: 'string', enum: STAGES, description: 'stop after this stage' },
    },
    ['draft'],
  ),
  tool('pipeline_status', 'Show which stages of the pipeline are up to date and which are out of date, and why. Runs nothing.', {}, []),
  tool(
    'set_voice',
    'Change the speech voice, for one scene or for the whole demo. Only the setting changes; the audio is made again later.',
    {
      voice: { type: 'string', description: 'the voice name of the speech server, for example af_heart; "default" removes the voice of a scene' },
      scene: { type: 'string', description: 'the scene id for a voice of that scene only; omit to change the voice of the whole demo' },
    },
    ['voice'],
  ),
  tool(
    'regenerate_audio',
    'Make the speech audio again without recording or rendering the video: every scene whose text or voice changed, and the given scene even if nothing changed.',
    { scene: { type: 'string', description: 'a scene whose audio is made again even if nothing changed; omit for only the changed scenes' } },
    [],
  ),
];
