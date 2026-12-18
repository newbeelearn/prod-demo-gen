# Spec reference

A demo is one file, `demos/<name>/<name>.spec.ts`, with exactly one `test(...)`. The narration, captions and pacing are written in this file. `.build/<name>/narration.json` is generated from it by `pdg collect`: never edit that file.

```ts
import { test, expect } from '../../src/demo-fixture';

test('my-demo', async ({ page, demo }) => {
  await page.goto('http://localhost:3000/');
  await demo.scene('intro', 'First, we open the application.');
  await page.getByRole('button', { name: 'Start' }).click();       // codegen statements, untouched
  await demo.scene('result', 'The result appears.', { caption: 'Result' });
  await demo.end();
});
```

## demo.scene(id, narration?, options?)

Starts a scene. A scene lasts until the next `demo.scene()` or `demo.end()`. Everything the test does in between belongs to the scene.

| Argument | Meaning |
|---|---|
| `id` | kebab-case, unique in the file. Used for the audio file names. |
| `narration` | The spoken text. Omit it (or pass `null`) for a silent scene. It is also the on-screen caption unless `options.caption` is given. |
| `options.caption` | On-screen text when it should differ from the narration. |
| `options.tts` | Text sent to the speech engine when the pronunciation differs, for example narration `Open GSC.` with `tts: 'Open G S C.'`. For all scenes use `pronunciations` in the config instead. |
| `options.voice` | A speech voice for this scene only, for example `'bf_emma'`. Without it the scene uses `tts.voice` from the config. Changing it makes only this scene's audio again. |
| `options.padMs` | Pause after the narration ends (default: `padMs` from the config). |
| `options.offsetMs` | Delay before the narration starts, inside the scene (default 0). |
| `options.zoom` | `false`: the camera does not zoom in on the actions of this scene, and a zoom from the scene before ends when it starts. Only matters when `camera.auto` is on (see `docs/render.md`). |
| `options.ai` | Input for the AI steps, ignored when recording: a string (the hint) or `{ hint, context, instructions }`. A scene that has `ai` and no narration is filled in by `pdg narrate`. |

Forms:

```ts
await demo.scene('silent-step');                                          // no narration
await demo.scene('plain', 'Spoken and shown.');
await demo.scene('caption', 'Spoken text.', { caption: 'Shown text' });
await demo.scene('say', 'Open GSC.', { tts: 'Open G S C.' });
await demo.scene('guest', 'And now a second voice.', { voice: 'bf_emma' });
await demo.scene('slow', 'Take your time.', { padMs: 1000, offsetMs: 500 });
await demo.scene('options-only', null, { padMs: 300 });                  // silent scene with options
```

## Other calls

| Call | Meaning |
|---|---|
| `demo.wait(ms)` | A deliberate pause while recording (ignored in normal and collect runs). |
| `demo.end()` | Ends the last scene. Optional: the last scene also ends when the test ends. |
| `demo.focus(locator, { pause?, zoom? })` | While recording: scrolls the element into view, and the camera moves to it and stays for `pause` ms (default 1500; the recording waits that long). The zoom is as large as `camera.focusZoom` allows while the whole element fits, or `zoom`. Works whether `camera.auto` is on or off. Does nothing in normal and collect runs. Example: `await demo.focus(page.getByText('3 results'), { pause: 2000 });` |

While a format of `outputs.formats` with `mode: "record"` is recorded, `process.env.PDG_OUTPUT` holds its name (empty for the main video), so the spec can take another step for a phone layout (see `docs/outputs.md`).

While recording, a small script in the page notes every click, typing and select (and draws a ring where a click lands, `camera.ripple`). It starts with every page that is opened with `page.goto` or by the app; a page filled with `page.setContent` is not seen.

## How pacing works

- The audio drives the pace: a narrated scene is held until `offsetMs + audio length + padMs` has passed since the scene started. If the actions take longer than the audio, there is no hold and the rest of the scene is silent.
- Time before the first `demo.scene()` is silent pre-roll that is still part of the video.
- Every browser action is slowed down by `slowMo` while recording (see `docs/config-reference.md`).

## Rules

- Paste codegen statements between the markers and never edit or wrap them.
- One `test(...)` per file. Keep `test.setTimeout(...)` for long tests (the recording itself has no timeout).
- Do not call `page.screencast.*`, set a trace or set a viewport in the spec: the tool records and takes the size from `video.width` and `video.height` in the config.
- With iframes, define the frame once and reuse it: `const app = page.frameLocator('iframe[title="My App"]');`.

## AI input

```ts
await demo.scene('dates', null, { ai: 'Change the range to September and compare with the previous period' });
await demo.scene('filter', null, {
  ai: {
    hint: 'Filter the queries table to queries containing "csv"',   // what the scene is about
    context: 'Filters combine with AND; Clear resets all conditions.', // facts for this scene
    instructions: 'Keep it to one sentence.',                         // steering for this scene only
  },
});
```

The `ai` option does nothing while recording. `pdg observe <demo>` captures screenshots and page text at every scene boundary, and the AI steps use them together with the hint and the global `ai.title`, `ai.description` and `ai.context` settings. See `docs/ai.md`.

- Without the pipeline (`npx playwright test`) the markers do nothing: the spec is still a normal Playwright test.

Settings: `docs/config-reference.md`. Workflow: `docs/workflow.md`. Turning a codegen test into a demo: `docs/writing-demos.md`.
