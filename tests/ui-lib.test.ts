import { describe, it, expect } from 'vitest';
import { renderConfigSchema } from '../src/config-docs';
import { chatExport, describeCall, exportFileName, parseChatExport, parseSse, toolResults, type ChatMessage } from '../ui/src/lib/chat';
import { duration, goalsFromText, isKebab, pickScene, sceneChange, stepKind, stepsByScene } from '../ui/src/lib/format';
import {
  formatValue,
  getPath,
  matchesFilter,
  parseInput,
  setPath,
  settingFields,
  unsetPath,
  type SchemaNode,
  type SettingField,
} from '../ui/src/lib/settings';
import { choiceProblems, choicesOf, newFormat, outputLabel, withChoices } from '../ui/src/lib/outputs';

const fields = settingFields(JSON.parse(renderConfigSchema()) as SchemaNode);
const field = (path: string): SettingField => fields.find((f) => f.path === path) as SettingField;

describe('settings form', () => {
  it('turns the schema into one field per setting with the right kind', () => {
    expect(fields.find((f) => f.path === '$schema')).toBeUndefined();
    expect(field('padMs')).toMatchObject({ group: 'general', kind: 'integer', defaultValue: 400, min: 0 });
    expect(field('tts.speed')).toMatchObject({ group: 'tts', kind: 'number' });
    expect(field('trace').kind).toBe('boolean');
    expect(field('ai.level')).toMatchObject({ kind: 'enum', options: ['steps', 'hint', 'text', 'facts', 'images'] });
    expect(field('tts.format')).toMatchObject({ kind: 'enum', options: ['wav'] });
    expect(field('ai.prompt.system').kind).toBe('lines');
    expect(field('pronunciations').kind).toBe('json');
    expect(field('ai.styles').kind).toBe('json');
    expect(field('ai.narration.model').group).toBe('ai.narration');
    expect(field('ai.narration.model').description).toContain('model name');
  });

  it('parses and formats input', () => {
    expect(parseInput(field('padMs'), '650')).toEqual({ ok: true, value: 650 });
    expect(parseInput(field('padMs'), '6.5')).toEqual({ ok: false, error: 'enter a whole number' });
    expect(parseInput(field('padMs'), '-1')).toEqual({ ok: false, error: 'must be at least 0' });
    expect(parseInput(field('ai.narration.temperature'), '3')).toEqual({ ok: false, error: 'must be at most 2' });
    expect(parseInput(field('trace'), 'true')).toEqual({ ok: true, value: true });
    expect(parseInput(field('pronunciations'), '{"GSC":"G S C"}')).toEqual({ ok: true, value: { GSC: 'G S C' } });
    expect(parseInput(field('pronunciations'), '{GSC}')).toEqual({ ok: false, error: 'not valid JSON' });
    expect(parseInput(field('ai.prompt.system'), 'a\nb')).toEqual({ ok: true, value: ['a', 'b'] });
    expect(formatValue(field('ai.prompt.system'), ['a', 'b'])).toBe('a\nb');
    expect(formatValue(field('padMs'), undefined)).toBe('');
  });

  it('sets and removes values by path and drops empty objects', () => {
    const a = setPath({}, 'ai.narration.model', 'qwen');
    expect(a).toEqual({ ai: { narration: { model: 'qwen' } } });
    expect(getPath(a, 'ai.narration.model')).toBe('qwen');
    expect(getPath(a, 'ai.vision.model')).toBeUndefined();
    const b = setPath(a, 'padMs', 500);
    expect(unsetPath(b, 'ai.narration.model')).toEqual({ padMs: 500 });
    expect(unsetPath(b, 'video.fps')).toBe(b);
  });

  it('filters by path and description', () => {
    expect(fields.filter((f) => matchesFilter(f, 'loudness')).map((f) => f.path)).toEqual(['audio.loudnessLUFS']);
    expect(fields.filter((f) => matchesFilter(f, '')).length).toBe(fields.length);
  });
});

describe('format helpers', () => {
  it('reads goals and checks names', () => {
    expect(goalsFromText(' open the menu \n\n# a comment\nsearch for x\n')).toEqual(['open the menu', 'search for x']);
    expect(isKebab('my-demo-2')).toBe(true);
    expect(isKebab('My_Demo')).toBe(false);
    expect(duration('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:12.340Z')).toBe('12.3 s');
  });

  it('sceneChange sends only what changed', () => {
    const before = { id: 'intro', narration: 'Hi.', caption: 'Hello', padMs: 300 };
    const same = { id: 'intro', narration: 'Hi.', caption: 'Hello', tts: '', voice: '', padMs: '300', offsetMs: '', ai: '' };
    expect(sceneChange(before, same)).toEqual({ change: {}, error: null });
    expect(sceneChange(before, { ...same, narration: 'Hello there.', caption: '', padMs: '', ai: 'greet' })).toEqual({
      change: { narration: 'Hello there.', ai: 'greet', clear: ['caption', 'padMs'] },
      error: null,
    });
    expect(sceneChange(before, { ...same, narration: '  ', id: 'start' }).change).toEqual({ rename: 'start', silent: true });
    expect(sceneChange(before, { ...same, id: 'Bad Id' }).error).toMatch(/kebab-case/);
    expect(sceneChange(before, { ...same, offsetMs: '1.5' }).error).toMatch(/offsetMs must be a whole number/);
    expect(sceneChange(before, { ...same, voice: 'bf_emma' }).change).toEqual({ voice: 'bf_emma' });
    expect(sceneChange(before, { ...same, zoom: false }).change).toEqual({ zoom: 'off' });
    expect(sceneChange({ ...before, zoom: false }, { ...same, zoom: true }).change).toEqual({ clear: ['zoom'] });
    expect(sceneChange({ ...before, zoom: false }, { ...same, zoom: false }).change).toEqual({});
  });

  it('stepKind names what a recorded step does', () => {
    expect(stepKind('open "http://app.test/"', "await page.goto('http://app.test/');")).toBe('open');
    expect(stepKind('click button "Go"', "await page.getByRole('button', { name: 'Go' }).click();")).toBe('click');
    expect(stepKind('hover over link "Docs"', "await page.getByRole('link').hover();")).toBe('click');
    expect(stepKind('fill textbox "Name" with "Ada"', "await page.getByRole('textbox').fill('Ada');")).toBe('type');
    expect(stepKind("await expect(page.locator('#count')).toHaveText('1');", "await expect(page.locator('#count')).toHaveText('1');")).toBe('check');
    expect(stepKind('await demo.wait(500);', 'await demo.wait(500);')).toBe('wait');
    expect(stepKind('const widget = page.frameLocator(...)', "const widget = page.frameLocator('iframe');")).toBe('code');
  });

  it('stepsByScene groups the statements under their scene marker', () => {
    const items = [{ markerId: null, n: 1 }, { markerId: 'a', n: 2 }, { markerId: null, n: 3 }, { markerId: null, n: 4 }, { markerId: 'b', n: 5 }];
    const { before, scenes } = stepsByScene(items);
    expect(before.map((i) => i.n)).toEqual([1]);
    expect(scenes.get('a')?.map((i) => i.n)).toEqual([3, 4]);
    expect(scenes.get('b')).toEqual([]);
  });

  it('pickScene keeps the chosen scene while it exists', () => {
    expect(pickScene(['a', 'b'], 'b')).toBe('b');
    expect(pickScene(['a', 'b'], 'gone')).toBe('a');
    expect(pickScene([], null)).toBe(null);
  });
});

describe('chat helpers', () => {
  it('splits a server-sent event stream into events and keeps the incomplete end', () => {
    const first = parseSse(': connected\n\nevent: message\ndata: {"a":1}\n\nevent: log\ndata: {"line":');
    expect(first.events).toEqual([{ event: 'message', data: '{"a":1}' }]);
    expect(first.rest).toBe('event: log\ndata: {"line":');
    expect(parseSse(`${first.rest}"x"}\r\n\r\n`).events).toEqual([{ event: 'log', data: '{"line":"x"}' }]);
  });

  it('says what a tool call does', () => {
    expect(describeCall({ name: 'run_demo', arguments: '{"draft":true}' })).toBe('Render a quick draft video');
    expect(describeCall({ name: 'add_scene', arguments: '{"goal":"open export"}' })).toBe('Record a new scene at the end: open export');
    expect(describeCall({ name: 'reauthor_scene', arguments: '{"scene":"dates","goal":"pick May"}' })).toBe('Record scene dates again in the browser: pick May');
    expect(describeCall({ name: 'set_pause', arguments: 'not json' })).toBe('Set the pause after ? to ? ms');
    expect(describeCall({ name: 'run_demo', arguments: '{"draft":false,"to":"synthesize"}' })).toBe('Run the pipeline up to synthesize');
    expect(describeCall({ name: 'set_voice', arguments: '{"voice":"bf_emma","scene":"intro"}' })).toBe('Use the voice bf_emma for scene intro');
    expect(describeCall({ name: 'regenerate_audio', arguments: '{}' })).toBe('Make the audio of the changed scenes again');
  });

  it('exports and reads a chat file, and refuses other files', () => {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_scenes', arguments: '{}' } }] },
      { role: 'tool', content: '- intro', tool_call_id: 'c1' },
    ];
    const file = chatExport('demo-a', messages, [], new Date('2026-12-06T10:20:30Z'));
    expect(parseChatExport(JSON.stringify(file))).toEqual(file);
    expect(toolResults(messages).get('c1')).toBe('- intro');
    expect(exportFileName('demo-a', new Date('2026-12-06T10:20:30Z'))).toBe('demo-a-chat-2026-12-06-10-20-30.json');
    expect(() => parseChatExport('{')).toThrow('the file is not JSON');
    expect(() => parseChatExport('{"format":"other"}')).toThrow('not a pdg chat export');
    expect(() => parseChatExport(JSON.stringify({ ...file, messages: [{ role: 'system', content: 'x' }] }))).toThrow('damaged');
  });
});

describe('outputs editor', () => {
  const effective = {
    outputs: {
      formats: [
        { name: 'vertical', aspect: '9:16', mode: 'reframe', fit: 'crop', mobile: false },
        { name: 'phone', aspect: '9:16', mode: 'record', fit: 'crop', viewport: { width: 390, height: 844 }, mobile: true },
      ],
      gif: { enabled: true, width: 640 },
      poster: { enabled: false },
    },
    review: { sheet: true, vision: false },
  };

  it('reads the choices from the effective settings', () => {
    const c = choicesOf(effective);
    expect(c.formats[1]).toEqual({ name: 'phone', aspect: '9:16', mode: 'record', fit: 'crop', viewportWidth: '390', viewportHeight: '844', mobile: true });
    expect([c.gif, c.poster, c.sheet, c.vision]).toEqual([true, false, true, false]);
    expect(choicesOf({})).toEqual({ formats: [], gif: false, poster: false, sheet: false, vision: false });
  });

  it('names a new shape after the free name', () => {
    const c = choicesOf(effective);
    expect(newFormat(c.formats).name).toBe('vertical-2');
    expect(newFormat(c.formats, '1:1').name).toBe('square');
  });

  it('finds the problems before saving', () => {
    const c = choicesOf(effective);
    expect(choiceProblems(c)).toEqual([]);
    const bad = { ...c, vision: true, sheet: false, formats: [...c.formats, { ...c.formats[0] }, { ...c.formats[1], name: 'Demo', viewportWidth: '100' }] };
    expect(choiceProblems(bad)).toEqual([
      'format "vertical": two formats have this name',
      'format "Demo": the name must be kebab-case, like vertical or square-feed',
      'format "Demo": the window needs a width and a height from 200 to 3840 px (or neither)',
      'the vision check needs the review sheet',
    ]);
  });

  it('writes the choices into the demo settings and keeps the others', () => {
    const c = choicesOf(effective);
    const out = withChoices({ padMs: 650, outputs: { gif: { width: 480 } }, review: { imageWidth: 320 } }, { ...c, poster: true, vision: true });
    expect(out).toEqual({
      padMs: 650,
      outputs: {
        formats: [
          { name: 'vertical', aspect: '9:16', mode: 'reframe', fit: 'crop' },
          { name: 'phone', aspect: '9:16', mode: 'record', viewport: { width: 390, height: 844 }, mobile: true },
        ],
        gif: { width: 480, enabled: true },
        poster: { enabled: true },
      },
      review: { imageWidth: 320, sheet: true, vision: true },
    });
  });

  it('labels the made outputs', () => {
    expect(outputLabel({ kind: 'format', name: 'phone', aspect: '9:16', mode: 'record' })).toBe('phone (9:16, recorded in this shape)');
    expect(outputLabel({ kind: 'poster', name: 'poster' })).toBe('Poster');
  });
});
