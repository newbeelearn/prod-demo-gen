import { resolveConfig } from './schemas/index';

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
  'ai.prompt.author': 'message of pdg author-probe, one line per element; placeholders: {{product}} {{goal}} {{plan}} {{title}} {{url}} {{view}} {{history}} {{elements}} (empty ones disappear)',
  'ai.author.role': 'which model settings pdg author-probe uses: narration (default) or implementer',
  'ai.author.maxElements': 'most elements shown to the model in one step (only elements inside the viewport are offered; the ones that fit the goal and the plan best are kept)',
  'ai.author.settleMs': 'milliseconds to wait after opening the page and after each action before the next snapshot',
  'ai.author.maxSteps': 'most steps of pdg author-probe --execute (--steps overrides it)',
  'ai.author.blockWords': 'an action on an element whose name contains one of these words is not performed unless the goal contains the word',
  'ai.prompt.authorPlanSystem': 'system prompt of the plan step of pdg author-probe, one line per element',
  'ai.prompt.authorPlan': 'message of the plan step, one line per element; placeholders: {{product}} {{goal}} {{title}} {{url}} (empty ones disappear)',
  'ai.author.plan': 'let the model write a short plan first and show it at every step (--no-plan switches it off)',
  'ai.author.vision': 'give the model a picture of the page at every step: off (default), screenshot, or marks (screenshot with the numbers of the listed elements drawn on it); needs a model that accepts images',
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

function renderBlock(tree: Tree, prefix: string, depth: number, lines: string[]): void {
  const indent = '  '.repeat(depth);
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (isPlainObject(value) && Object.keys(value).length > 0) {
      lines.push(`${indent}${key}: {`);
      renderBlock(value, path, depth + 1, lines);
      lines.push(`${indent}},`);
    } else if (Array.isArray(value) && value.length > 0) {
      lines.push(`${indent}${key}: [  // ${docFor(path)}`);
      for (const element of value) lines.push(`${indent}  ${literal(element)},`);
      lines.push(`${indent}],`);
    } else if (Array.isArray(value)) {
      lines.push(`${indent}${key}: [],  // ${docFor(path)}`);
    } else {
      lines.push(`${indent}${key}: ${literal(value)},  // ${docFor(path)}`);
    }
    if (depth === 0) lines.push('');
  }
}

export type TemplateKind = 'demo' | 'global';

export function renderConfigTemplate(kind: TemplateKind = 'demo'): string {
  const lines: string[] = [];
  renderBlock(docTree(), '', 0, lines);
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const importPath = kind === 'demo' ? '../../src/schemas/index' : './src/schemas/index';
  const scope =
    kind === 'demo'
      ? 'Settings for this demo only; anything omitted comes from pdg.config.ts.'
      : 'Settings for all demos; a demo can override them in demos/<name>/demo.config.ts.';
  return [
    `import { defineConfig } from '${importPath}';`,
    '',
    `// ${scope}`,
    '// Uncomment what you need. The values shown are the defaults.',
    '// Full reference: docs/config-reference.md',
    'export default defineConfig({',
    ...lines.map((l) => (l === '' ? '' : `  // ${l}`)),
    '});',
    '',
  ].join('\n');
}

function defaultCell(value: unknown): string {
  if (value instanceof Raw) return '(none)';
  if (Array.isArray(value)) return value.length === 0 ? '`[]`' : `(${value.length} lines; see config-docs --template)`;
  return `\`${literal(value)}\``;
}

export function renderConfigReference(): string {
  const rows = leaves(docTree()).map((l) => `| \`${l.path}\` | ${defaultCell(l.value)} | ${docFor(l.path)} |`);
  return [
    '# Configuration reference',
    '',
    'Generated by `node bin/pdg.js config-docs`; do not edit by hand.',
    'Set values in `pdg.config.ts` (all demos) or `demos/<name>/demo.config.ts` (one demo; objects are merged, other values replace).',
    'A commented template with every setting: `node bin/pdg.js config-docs --template`.',
    '',
    '| Setting | Default | Description |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
