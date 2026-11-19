import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderConfigTemplate } from './config-docs';
import { assertDemoName } from './project';

export function specTemplate(name: string, url: string): string {
  return [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    '// DEMO SPEC. The narration, the captions and the pacing live in this file.',
    '//',
    '// demo.scene(id, narration?, options?)   starts a scene; it lasts until the next demo.scene() or demo.end()',
    '//   id         kebab-case, unique in this file (used for the audio file names)',
    '//   narration  the spoken text. Omit it (or pass null) for a silent scene.',
    '//              It is also the on-screen caption unless options.caption is set.',
    '//   options    all optional:',
    '//     caption   on-screen text when it should differ from the narration',
    '//     tts       text sent to the speech engine when the pronunciation differs',
    "//               (for example { tts: 'Open G S C.' } for the narration 'Open GSC.')",
    '//     padMs     pause after the narration ends (default: padMs from the config)',
    '//     offsetMs  delay before the narration starts, inside the scene',
    '//     ai        input for the AI steps, ignored when recording: a hint string',
    '//               or { hint, context, instructions }',
    '// demo.wait(ms)   deliberate pause while recording',
    '// demo.end()      ends the last scene (optional)',
    '//',
    '// Rules: paste codegen statements between the markers and do not edit them;',
    '// one test per file; narration.json is generated from this file, never edit it.',
    '// More: docs/spec-reference.md',
    '',
    `test('${name}', async ({ page, demo }) => {`,
    '  // test.setTimeout(120_000);   // long tests: keep this line (recording has no timeout)',
    '',
    `  await page.goto(${JSON.stringify(url)});`,
    "  await demo.scene('intro', 'TODO: say what this demo shows.');",
    '  // ...codegen lines for the first part...',
    '',
    "  await demo.scene('step-one', 'TODO: describe the first step.');",
    '  // ...codegen lines for the first step...',
    '',
    '  // More scene forms (uncomment to use):',
    "  // await demo.scene('silent-step');                                              // no narration",
    "  // await demo.scene('with-caption', 'Spoken text.', { caption: 'Shown text' });",
    "  // await demo.scene('pronunciation', 'Open GSC.', { tts: 'Open G S C.' });",
    "  // await demo.scene('slow-step', 'Take your time.', { padMs: 1000, offsetMs: 500 });",
    "  // await demo.scene('ai-scene', null, { ai: 'What this scene shows, in a few words' });",
    '  // await demo.wait(1000);                                                          // pause',
    '',
    '  // Iframes: define the frame once and use it for every statement inside it:',
    `  // const app = page.frameLocator('iframe[title="My App"]');`,
    "  // await app.getByRole('button', { name: 'Save' }).click();",
    '',
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
}

export function scaffoldDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  if (fs.existsSync(dir)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  fs.writeFileSync(spec, specTemplate(name, url));
  fs.writeFileSync(config, renderConfigTemplate('demo'));
  return [spec, config];
}

export function bareSpecTemplate(name: string, url: string): string {
  return [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    '// DEMO SPEC (bare). Record it with: pdg codegen <name>    then split it into scenes: pdg propose <name> --apply',
    '// Scene markers: demo.scene(id, narration?, options?). More: docs/spec-reference.md',
    '',
    `test('${name}', async ({ page, demo }) => {`,
    `  await page.goto(${JSON.stringify(url)});`,
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
}

export function scaffoldBareDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  if (fs.existsSync(spec)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const created: string[] = [];
  fs.writeFileSync(spec, bareSpecTemplate(name, url));
  created.push(spec);
  if (!fs.existsSync(config)) {
    fs.writeFileSync(config, renderConfigTemplate('demo'));
    created.push(config);
  }
  return created;
}
