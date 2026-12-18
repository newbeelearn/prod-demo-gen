import { z } from 'zod';
import { ConfigSchema, resolveConfig } from './schemas/index';

export const CONFIG_DOCS: Record<string, string> = {
  'tts.baseURL': 'OpenAI-compatible TTS server; requests go to {baseURL}/audio/speech',
  'tts.model': 'model name sent to the TTS server',
  'tts.voice': 'voice name',
  'tts.format': 'audio format requested from the server (only wav is supported)',
  'tts.speed': 'speaking speed multiplier',
  'tts.extra': 'extra fields merged into every TTS request body',
  'tts.apiKey': 'sent as a Bearer token if your TTS server needs one',
  padMs: 'pause after the narration of a scene ends, in ms (per scene: { padMs })',
  slowMo: 'delay before each browser action while recording, in ms (collecting always runs at full speed)',
  trace: 'Playwright trace in record mode; keep false, a trace makes the video show gray margins',
  'video.width': 'video width and browser viewport width, in px',
  'video.height': 'video height and browser viewport height, in px',
  'video.fps': 'frames per second of the recording and of the final video',
  'browser.channel':
    'browser for recording, authoring and codegen: auto (Playwright Chromium, else installed Google Chrome, else Microsoft Edge), chromium, chrome or msedge',
  'camera.auto':
    'zoom in on every click, typing and select of the recording; off by default, turn it on in demo.config.json (or pdg.config.json); a scene opts out with { zoom: false }; demo.focus() zooms either way',
  'camera.zoom': 'how far the automatic zoom goes in (1 = no zoom)',
  'camera.focusZoom': 'the largest zoom of a demo.focus() shot; the element always fits on screen',
  'camera.transitionMs': 'how long the camera takes to move, in ms; it starts before the action so that it arrives with it',
  'camera.holdMs': 'how long the camera stays after the last action before it goes back to the whole page, in ms',
  'camera.ripple': 'draw a ring where each click lands while recording',
  'camera.rippleColor': 'colour of the click ring (CSS colour)',
  'frame.style': 'none (the page fills the video), browser (a window with an address bar) or plain (a window without a bar), on a background',
  'frame.preset': 'colours of the background and the bar: snow, ink, ocean or sunset',
  'frame.background': "background instead of the preset's: one CSS colour, or two separated by a comma for a gradient",
  'frame.bar': "light or dark address bar instead of the preset's",
  'frame.padding': 'space around the window, in px at the video size',
  'frame.radius': 'corner radius of the window, in px',
  'frame.shadow': 'a soft shadow under the window',
  'outputs.formats':
    'more videos of the demo in other shapes, each { name, aspect, mode, fit, width, viewport, mobile }: aspect like 9:16, 1:1 or 4:5; mode reframe (cut from the recording, the default) or record (the spec is recorded again in a window of that shape, for the page\'s own layout); see docs/outputs.md',
  'outputs.gif.enabled': 'also make demo.gif, a short silent loop of the video (for a README or a chat)',
  'outputs.gif.width': 'width of the GIF in px',
  'outputs.gif.fps': 'frames per second of the GIF',
  'outputs.gif.maxSeconds': 'the GIF stops after this many seconds',
  'outputs.gif.scene': 'make the GIF of this scene only (from its start)',
  'outputs.poster.enabled': 'also make poster.png, one picture of the video (for a thumbnail or a link preview)',
  'outputs.poster.scene': 'take the poster from the end of this scene; without it, from the end of the last scene with an action',
  'outputs.poster.atMs': 'take the poster at this time of the video, in ms (wins over scene)',
  'review.sheet': 'make a review sheet: one picture per scene next to its narration, to check them all at a glance',
  'review.vision': 'ask the vision model (ai.vision) whether each picture fits its narration; a mismatch is a warning, never an error',
  'review.imageWidth': 'width in px of the pictures of the review sheet (and of the ones sent to the vision model)',
  'frame.url': 'address shown in the bar; empty hides it; without it the address of the recorded page is shown',
  syncOffsetMs: 'how far the video lags the timeline, in ms; measure it with "pdg calibrate"',
  'captions.fontName': 'font of the burned-in captions',
  'captions.fontSize': 'caption font size in px at the video size',
  'captions.primaryColour': 'caption text colour, ASS format &HAABBGGRR',
  'captions.outlineColour': 'caption outline colour, ASS format &HAABBGGRR',
  'captions.borderStyle': '1 = outline with shadow, 3 = opaque box behind the text',
  'captions.marginV': 'distance of the captions from the bottom edge, in px',
  'captions.maxCharsPerLine': 'caption line width in characters',
  'captions.maxLines': 'maximum caption lines per cue',
  'captions.minCueMs': 'caption cues shorter than this are merged with a neighbour, in ms',
  'audio.loudnessLUFS': 'target loudness of every narration clip',
  'audio.trimSilence': 'trim silence at the start and end of every narration clip',
  'lint.msPerChar': 'estimated speaking time per character, used by lint',
  'lint.maxNarrationMs': 'lint warns when the estimated narration of a scene is longer than this, in ms',
  'lint.maxTailMs': 'lint warns when actions continue this long after the narration ended, in ms',
  'lint.maxSilentSceneMs': 'lint warns about silent scenes longer than this, in ms',
  pronunciations: "words to respell before speaking, for example { GSC: 'G S C' }",
};

const LLM_DOCS: Record<string, string> = {
  baseURL: 'OpenAI-compatible chat server; requests go to {baseURL}/chat/completions',
  model: 'model name sent to the server',
  apiKey: 'sent as a Bearer token if the server needs one',
  temperature: 'sampling temperature; lower is more predictable',
  maxTokens: 'maximum tokens in one answer (raise it for models that think before answering)',
  timeoutMs: 'time limit for one request, in ms',
  retries: 'how often the model is asked again when its answer is invalid',
  jsonMode: 'how JSON answers are requested: json_schema, json_object or none (falls back automatically)',
  extra: 'extra fields merged into every request body, for example { chat_template_kwargs: { enable_thinking: false } }',
};

const ROLE_NOTES: Record<string, string> = {
  narration: 'narration model',
  implementer: 'implementer model (reserved for the scene-proposal step)',
  vision: 'vision model (reads screenshots of the application)',
};

for (const role of ['narration', 'implementer', 'vision']) {
  for (const [key, doc] of Object.entries(LLM_DOCS)) {
    CONFIG_DOCS[`ai.${role}.${key}`] = `${ROLE_NOTES[role]}: ${doc}`;
  }
}

Object.assign(CONFIG_DOCS, {
  'ai.title': 'product or demo title, given to the model as context',
  'ai.description': 'one or two sentences about the product, given to the model as context',
  'ai.context': 'facts about the product that the narration may use (longer than the description)',
  'ai.style': 'name of a style in ai.styles, or the style text itself',
  'ai.styles.concise': 'style: friendly, one or two short sentences (add your own names under ai.styles, select one with ai.style)',
  'ai.styles.caption': 'style: one short caption-like sentence',
  'ai.styles.explainer': 'style: two sentences that also say why the scene is useful',
  'ai.styles.tutorial': 'style: instructive, speaking to the viewer as "you"',
  'ai.level': 'evidence level used by pdg narrate: steps, hint, text, facts or images',
  'ai.minChars': 'shortest accepted narration, in characters (a style can carry its own)',
  'ai.maxChars': 'longest accepted narration, in characters (a style can carry its own)',
  'ai.observe.imageWidth': 'width of the screenshots stored by "pdg observe", in px (smaller images cost fewer tokens)',
  'ai.observe.imageQuality': 'JPEG quality of those screenshots, 1 to 100',
  'ai.brief.maxTextChars': 'most characters of page text given to the model per scene',
  'ai.brief.maxChangeLines': 'most added page-text lines listed per scene (removed lines: a third of it)',
  'ai.brief.previousScenes': 'how many earlier narrations the model sees for continuity',
  'ai.prompt.system': 'system prompt, one line per element; placeholders: {{style}} {{minChars}} {{maxChars}} {{examplesNote}}',
  'ai.prompt.user': 'scene message, one line per element; placeholders: {{product}} {{background}} {{previous}} {{scene}} {{goal}} {{notes}} {{instructions}} {{steps}} {{pageText}} {{changes}} {{facts}} {{imagesNote}} {{sceneId}} {{position}} (empty ones disappear)',
  'ai.prompt.examples': 'optional example exchanges, each { user: "the scene message", narration: "the answer" }; none by default because small models are easily confused by examples',
  'ai.prompt.factsSystem': 'system prompt of the vision model that looks at the screenshots (level facts)',
  'ai.prompt.facts': 'question to the vision model, one line per element; placeholder: {{goal}}',
  'ai.prompt.proposeSystem': 'system prompt of pdg propose, one line per element; placeholders: {{maxScenes}} {{minStatements}} {{product}} {{existing}} {{outline}} {{startNote}}',
  'ai.prompt.propose': 'message of pdg propose, one line per element; placeholders: {{product}} {{existing}} {{outline}} {{startNote}} {{maxScenes}} {{minStatements}} (empty ones disappear)',
  'ai.propose.role': 'which model settings pdg propose uses: narration (default) or implementer',
  'ai.propose.maxScenes': 'most scenes pdg propose adds in one run; further proposals are dropped',
  'ai.propose.minStatements': 'fewest steps in a proposed scene; a proposal closer than this to another scene is dropped',
  'ai.prompt.authorSystem': 'system prompt of pdg author-probe, one line per element',
  'ai.prompt.author': 'message of pdg author-probe, one line per element; placeholders: {{product}} {{goal}} {{title}} {{url}} {{view}} {{history}} {{elements}} (empty ones disappear)',
  'ai.author.role': 'which model settings pdg author-probe uses: narration (default) or implementer',
  'ai.author.maxElements': 'most elements listed to the model in one step; all named elements of the page are candidates, the ones that fit the goal best come first, those in the visible part get a small bonus',
  'ai.author.settleMs': 'milliseconds to wait after opening the page and after each action; then it waits (up to 6 seconds) until the page stops changing',
  'ai.author.maxSteps': 'most steps of pdg author-probe --execute (--steps overrides it)',
  'ai.author.blockWords': 'an action on an element whose name contains one of these words is not performed unless the goal contains the word',


  'ai.author.vision': 'give the model a screenshot of the page at every step: off (default) or screenshot; needs a model that accepts images',
  'ai.author.imageQuality': 'JPEG quality, 10 to 100, of the screenshots',
});

class Raw {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

export const EXTRA_SETTINGS: { path: string; example: string; value: string }[] = [
  { path: 'tts.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'frame.background', example: "'#0f172a,#1e293b'", value: '#0f172a,#1e293b' },
  { path: 'frame.bar', example: "'dark'", value: 'dark' },
  { path: 'frame.url', example: "'shop.example.com'", value: 'shop.example.com' },
  { path: 'outputs.gif.scene', example: "'checkout'", value: 'checkout' },
  { path: 'outputs.poster.scene', example: "'checkout'", value: 'checkout' },
  { path: 'outputs.poster.atMs', example: '4000', value: '4000' },
  { path: 'ai.narration.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.implementer.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  { path: 'ai.vision.apiKey', example: "'your-api-key'", value: 'your-api-key' },
  {
    path: 'ai.context',
    example: "'Facts about the product that the narration may use.'",
    value: 'Facts about the product that the narration may use.',
  },
  { path: 'ai.title', example: "'My product'", value: 'My product' },
  {
    path: 'ai.description',
    example: "'One or two sentences about the product.'",
    value: 'One or two sentences about the product.',
  },
];

type Tree = { [key: string]: unknown };

function isPlainObject(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Raw);
}

function docTree(): Tree {
  const tree = JSON.parse(JSON.stringify(resolveConfig({}))) as Tree;
  for (const extra of EXTRA_SETTINGS) {
    const parts = extra.path.split('.');
    let node = tree;
    for (const part of parts.slice(0, -1)) node = node[part] as Tree;
    node[parts[parts.length - 1]] = new Raw(extra.example);
  }
  return tree;
}

function literal(value: unknown): string {
  if (value instanceof Raw) return value.text;
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (isPlainObject(value)) return '{}';
  return String(value);
}

function docFor(path: string): string {
  const doc = CONFIG_DOCS[path];
  if (doc === undefined) throw new Error(`config-docs: no description for setting "${path}"`);
  return doc;
}

function leaves(tree: Tree, prefix: string = ''): { path: string; value: unknown }[] {
  const out: { path: string; value: unknown }[] = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) out.push(...leaves(value, path));
    else out.push({ path, value });
  }
  return out;
}

export function configLeafPaths(): string[] {
  return leaves(docTree()).map((l) => l.path);
}

interface SchemaNode {
  description?: string;
  properties?: Record<string, SchemaNode>;
  [key: string]: unknown;
}

function describeNode(node: SchemaNode, prefix: string): void {
  for (const [key, child] of Object.entries(node.properties ?? {})) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    const doc = CONFIG_DOCS[path];
    if (doc !== undefined) child.description = doc;
    describeNode(child, path);
  }
}

export function renderConfigSchema(): string {
  const schema = z.toJSONSchema(ConfigSchema, { io: 'input' }) as SchemaNode;
  describeNode(schema, '');
  const properties = { $schema: { type: 'string', description: 'path of this schema file, for editors' }, ...schema.properties };
  const out = { ...schema, title: 'pdg settings', properties };
  return JSON.stringify(out, null, 2) + '\n';
}

function defaultCell(value: unknown): string {
  if (value instanceof Raw) return '(none)';
  if (Array.isArray(value)) return value.length === 0 ? '`[]`' : `(${value.length} lines; the default is in pdg.config.schema.json)`;
  return `\`${literal(value)}\``;
}

export function renderConfigReference(): string {
  const rows = leaves(docTree()).map((l) => `| \`${l.path}\` | ${defaultCell(l.value)} | ${docFor(l.path)} |`);
  return [
    '# Configuration reference',
    '',
    'Generated by `node bin/pdg.js config-docs`; do not edit by hand.',
    'Set values in `pdg.config.json` (all demos) or `demos/<name>/demo.config.json` (one demo; objects are merged, other values replace).',
    'Editors check and complete both files with `pdg.config.schema.json` (generated by `node bin/pdg.js config-docs --schema`).',
    '',
    '| Setting | Default | Description |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
