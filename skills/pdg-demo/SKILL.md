---
name: pdg-demo
description: Make or update a narrated, captioned product demo video of a web app with pdg. Use when asked for a demo video, a walkthrough video, or to re-record a demo after the app changed.
---

# Narrated demo videos with pdg

pdg turns a Playwright test with `demo.scene()` markers into a narrated, captioned video: collect → synthesize (speech) → record → captions → audio → render → outputs.

pdg is a separate checkout (the prd-demo-gen repository, set up with `npm ci`). Its demos live in its `demos/` folder and its settings in its `pdg.config.json`, so run every command from that checkout as `node bin/pdg.js <command>` (below: `pdg`). If you do not know where the checkout is, ask the person for the path.

## Rules

- Set `PDG_RESULT=<file>` on every command and read that JSON instead of parsing the text output. It contains `{ "ok": true, "result": ... }` or `{ "ok": false, "error", "code", "next", "result"? }`.
- Act on `code`, not on the wording of `error` (see the table at the end). When `next` is set, it is the command to run.
- Never edit or wrap the Playwright statements in a spec. Only add, change or remove `demo.scene(...)` markers, or use `pdg scene`.
- One `test(...)` per spec. Never set a viewport, trace or screencast in the spec: the settings decide them.
- Ask the person before you overwrite their narration or delete a demo.

## 1. Check the machine

```
PDG_RESULT=/tmp/pdg.json node bin/pdg.js doctor --json
```

Every check with `required: true` must be `ok`. If `browser` fails, run `pdg setup`, or install Chrome or Edge. If `ffmpeg`, `ffprobe` or `libass` fails, install ffmpeg with libass, or set `PDG_FFMPEG`/`PDG_FFPROBE`. If `tts` fails, there is no speech server: use `--mock` for every run until there is one, and tell the person that the voice is a placeholder. `pdg capabilities --json` lists every command, option, stage and error code.

## 2. Create the demo and its steps

```
pdg new <demo> --url <start url>
```

Then get the steps in one of three ways:

- **Let the model operate the page** (needs `ai.narration` or `ai.implementer` set to a model server): `pdg author <demo> --goal "<first goal>" --goal "<second goal>" --narrate`. Each goal becomes one scene, and `--narrate` writes its narration. Add `--load-storage <file>` for a page behind a login.
- **The person records it:** `pdg codegen <demo>` opens a browser on their desktop. It does not work on a headless machine.
- **Write it yourself:** put Playwright statements in `demos/<demo>/<demo>.spec.ts`, with a marker before each part:
  ```ts
  await demo.scene('search', 'Search for a product by name.');
  await page.getByLabel('Search').fill('lamp');
  ```
  Use role and label locators. `docs/spec-reference.md` lists every scene option (caption, pauses, voice, zoom) and `demo.focus(locator)` for a close-up shot.

## 3. Draft, check, fix

```
PDG_RESULT=/tmp/pdg.json pdg run <demo> --draft [--mock]
PDG_RESULT=/tmp/pdg.json pdg lint <demo>
```

- `test-failed`: `result.diagnostics` names the scene, line, statement, reason, and the element that covered the target. It also points to a screenshot (`.build/<demo>/diagnostics/failure.png`), which you should look at. If the page changed, redo that scene with `pdg author <demo> --replace <scene> --goal "<what the scene shows>"`. If not, fix the locator.
- Lint warnings about narration that is too long for its scene: shorten it with `pdg scene <demo> <id> --narration "..."`, or give the scene more time with `--pad-ms`.
- Look at `.build/<demo>/demo.draft.mp4`. Take a few stills with `ffmpeg -ss <s> -i <file> -frames:v 1 still.png` if you cannot play video.

## 4. Make it look right, then render

Put settings in `demos/<demo>/demo.config.json`. Each one re-runs only the stages that depend on it.

- `{ "camera": { "auto": true } }`: zoom in on clicks and typing. Turn it off for one scene with `pdg scene <demo> <id> --zoom off`.
- `{ "frame": { "style": "browser", "preset": "ocean" } }`: show the page in a browser window on a background.
- `{ "outputs": { "formats": [{ "name": "vertical", "aspect": "9:16" }], "gif": { "enabled": true }, "poster": { "enabled": true } } }`: other shapes, a GIF and a poster (`docs/outputs.md`). Use `"mode": "record", "mobile": true` for a real phone layout.
- `{ "review": { "sheet": true, "vision": true } }`: one picture per scene, checked against its narration by `ai.vision`. A mismatch is a warning in `result` and the run output. Read it and fix the narration or the steps.

Then run the final render, without `--draft`:

```
PDG_RESULT=/tmp/pdg.json pdg run <demo>
```

Deliver `.build/<demo>/demo.mp4` and whatever is in `.build/<demo>/outputs/` (listed in `outputs.json`). Tell the person if it was made with `--mock`.

## Error codes

| code | do this |
|---|---|
| `missing-input` | run `next` (an earlier stage), or `pdg run <demo>` |
| `test-failed` | read `result.diagnostics` and the screenshot; fix or re-author that scene |
| `settings-invalid` | fix the named setting in `pdg.config.json` or `demos/<demo>/demo.config.json` (`docs/config-reference.md`) |
| `speech-server` | the speech server is down or `tts.baseURL` is wrong; run with `--mock` or ask the person |
| `model-server` | the model server is down or `ai.*.baseURL` is wrong; run `pdg llm-check` |
| `model-answer` | the model gave an unusable answer; follow the hint in `error` (often `maxTokens` or thinking) |
| `tool-missing` | run `pdg doctor --json` and fix what it reports |
| `usage` | fix the command line (`pdg <command> --help`) |
| `failed` | read `error`; if it is unclear, show it to the person |
