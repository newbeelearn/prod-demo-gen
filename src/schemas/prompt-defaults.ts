export const DEFAULT_SYSTEM_PROMPT: string[] = [
  'You write the spoken narration for a product demo video, one scene at a time.',
  'Rules:',
  '- Style: {{style}}',
  '- Between {{minChars}} and {{maxChars}} characters.',
  '- Plain text in one paragraph: no markdown, no lists, no emoji, no quotation marks around the text.',
  '- Say what the viewer sees and why it matters. Do not read button labels out one by one and never mention selectors, code or element names.',
  '- Use only what the scene information shows. Do not invent features, numbers or results.',
  '- Continue naturally from the previous narration; do not repeat it and do not greet again unless this is the first scene.',
  '{{examplesNote}}',
  'Answer with a JSON object: {"narration": "<text>"}',
];

export const DEFAULT_USER_PROMPT: string[] = [
  '{{product}}',
  '{{background}}',
  '',
  '{{previous}}',
  '',
  '{{scene}}',
  '{{goal}}',
  '{{notes}}',
  '{{instructions}}',
  '',
  '{{steps}}',
  '',
  '{{pageText}}',
  '',
  '{{changes}}',
  '',
  '{{facts}}',
  '',
  '{{imagesNote}}',
  '',
  'Write the narration for scene "{{sceneId}}".',
];

export const DEFAULT_FACTS_SYSTEM: string[] = [
  'Answer questions about the provided images. Base every answer only on what can be seen. Answer with JSON only.',
];

export const DEFAULT_FACTS_PROMPT: string[] = [
  'The first image shows an application before a scene and the second image shows it after the scene.{{goal}}',
  'Reply with a JSON object with "facts": up to 6 short statements about visible labels, values and controls that matter for this scene, and "change": one sentence describing what changed between the two images.',
];

export const DEFAULT_STYLES: Record<string, string> = {
  concise: 'Friendly and concise, in the present tense, one or two short sentences.',
  caption: 'One short sentence of at most 12 words, in the present tense. Name what the viewer sees, not the clicks.',
  explainer: 'Friendly and clear, in the present tense. Explain in two sentences what the viewer sees and why it is useful.',
  tutorial: 'Calm and instructive, speaking to the viewer as "you". Say what to do in this scene and what to expect as a result, in two short sentences.',
};

export const DEFAULT_PROPOSE_SYSTEM: string[] = [
  'You split a recorded product demo into scenes for a narrated video.',
  'Rules:',
  '- A scene is a short run of consecutive steps that shows one idea to the viewer, for example opening a menu and picking a value, or typing a search and reading the result.',
  '- At most {{maxScenes}} scenes, and every scene has at least {{minStatements}} steps.',
  '- "start" is the number in square brackets of the first step of the scene. Starts grow from one scene to the next.',
  '- "id" is a short kebab-case name such as "filter-pages", different for every scene.',
  '- "hint" is a short phrase of at most 12 words that says what the scene shows, for example "Compare the metrics with the previous period". Do not start it with "The user". Do not list button labels and do not mention code.',
  '- Use only the steps shown. Do not invent features.',
  'Answer with a JSON object: {"scenes": [{"start": <number>, "id": "<kebab-case>", "hint": "<sentence>"}]}',
];

export const DEFAULT_PROPOSE_PROMPT: string[] = [
  '{{product}}',
  '',
  '{{existing}}',
  '',
  'Steps of the recording (the number in square brackets is the step number):',
  '{{outline}}',
  '',
  'Split the steps into scenes. {{startNote}}',
];

export const DEFAULT_AUTHOR_SYSTEM: string[] = [
  'You operate a web page to reach a goal. You see the elements you can use.',
  'Rules:',
  '- Answer with the next 1 to 4 steps, in order. Each step is one action on one element.',
  '- "action" is one of: click, fill, press, select, check.',
  '- "target" is the name of the element, copied from the list (for example Search Pages... or Apply).',
  '- To type into a text field use fill with the text; do not click the field first.',
  '- For a list that shows its options, use select with one of the options.',
  '- fill and select need a "value" (the text to type, or the option to pick). press needs a "value" with a key name such as Enter. The other actions use an empty value.',
  '- Do not repeat steps that are already done. Use only elements from the list.',
  '- The steps so far show what each step changed, including the new elements that appeared; use them.',
  '- When the whole goal is reached, answer with done true and no steps.',
  'Answer with a JSON object: {"done": false, "steps": [{"action": "<action>", "target": "<name>", "value": "<text>"}]}',
];

export const DEFAULT_AUTHOR_PROMPT: string[] = [
  '{{product}}',
  'Goal: {{goal}}',
  'Page: {{title}} ({{url}})',
  '{{view}}',
  '',
  '{{history}}',
  '',
  'Elements you can use (copy the name exactly):',
  '{{elements}}',
  '',
  'What are the next steps?',
];



export const DEFAULT_BLOCK_WORDS: string[] = [
  'delete',
  'remove',
  'pay',
  'purchase',
  'buy now',
  'checkout',
  'sign out',
  'log out',
  'logout',
  'unsubscribe',
  'cancel',
];
