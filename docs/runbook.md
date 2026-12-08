# Runbook

## Start of a session

```
docker start kokoro            # TTS server (see docs/kokoro-setup.md)
node bin/pdg.js doctor         # all required lines must show a check mark
```

## Everyday commands

| Goal | Command |
|---|---|
| New demo skeleton | `node bin/pdg.js new <name> --url <url>` |
| Whole pipeline | `node bin/pdg.js run <demo>` |
| Quick preview render | `node bin/pdg.js run <demo> --draft` |
| Try without the TTS server | `node bin/pdg.js run <demo> --mock --draft` |
| App under test changed | `node bin/pdg.js run <demo> --from record` |
| Re-run one stage range | `node bin/pdg.js run <demo> --from captions --to render` |
| What would run again, and why | `node bin/pdg.js status <demo>` |
| Audio only, then listen | `node bin/pdg.js run <demo> --to synthesize` (add `--redo-audio <ids>` to make given scenes again) |
| A voice for one scene | `node bin/pdg.js scene <demo> <id> --voice <name>` (`--clear voice` removes it) |
| Look for problems | `node bin/pdg.js lint <demo>` |
| Review page | `node bin/pdg.js preview <demo>`, open `.build/<demo>/preview.html` |
| Re-measure video/timeline offset | `node bin/pdg.js calibrate --runs 5` (then set `syncOffsetMs`) |
| Check audio/video sync | `node bin/pdg.js verify-sync` (expect PASS)
| Try a TTS server, voice or sentence | `node bin/pdg.js tts-check --text "Your sentence."` (also `--voice`, `--model`, `--speed`); the clip is `.build/tts-check/check.wav` |
| Check the language model | `node bin/pdg.js llm-check [--role narration\|implementer]` (latency, tokens per second, JSON mode, thinking) |
| Change one scene marker | `node bin/pdg.js scene <demo> <id> --narration "..."` (see `docs/spec-tools.md`) |
| Convert old `.ts` config files | `node bin/pdg.js config-migrate` |
| Local web interface | `node bin/pdg.js ui`, open `http://127.0.0.1:4321/` (see `docs/ui.md`) |

## Files in `.build/<demo>/`

`run.json` (what the last stage was told), `narration.json` (collect), `audio/*.wav` + `durations.json` (synthesize), `video.webm` + `timeline.json` (record), `captions.srt`, `narration.wav`, `demo.mp4` / `demo.draft.mp4`, `preview.html`, `manifest.json` (skip hashes), `pipeline.log`, `test-results/` (Playwright traces: never share).
Everything in `.build/` can be deleted; `run` recreates it.

## Results for other programs

When the environment variable `PDG_RESULT` holds a file path, a command writes its result to that file as JSON when it ends: `{ "ok": true, "result": ... }`, or `{ "ok": false, "error": "<message>" }` when it failed. The text output does not change. The result is the data that the command prints: for example the scene rows of `narrate`, the stage rows of `run` and the issues of `lint`. Commands that do not set a result write `"result": null`.

```
PDG_RESULT=/tmp/result.json node bin/pdg.js lint my-demo
```

## Troubleshooting

| Symptom (message) | Cause | Fix |
|---|---|---|
| `pdg.config.ts is no longer read` (or `demo.config.ts`) | settings are JSON files now | `node bin/pdg.js config-migrate` once |
| `... not found; run "pdg <stage> <demo>" first` | an earlier stage has not run | run that stage or `pdg run <demo>` |
| `TTS request ... failed` | Kokoro is not running | `docker start kokoro`, then `pdg doctor` |
| `record: no audio for scene "x"` | scene added or narration changed after synthesize | `pdg synthesize <demo>` (or `pdg run`) |
| `record: audio for scene "x" is out of date` | narration text, voice, pronunciations or audio settings changed | `pdg synthesize <demo>` |
| `audio for scene "x" changed since recording` | audio was re-synthesized after the recording | `pdg run <demo> --from record` |
| `playwright exited with status 1; no timeline written` | the test itself failed (selector, app not running, date-dependent text) | run `npx playwright test demos/<name>/<name>.spec.ts` and fix the test |
| `the test passed but timeline.json was not written` | the spec does not use the `demo` fixture | import from `../../src/demo-fixture` and add `demo` to the test arguments |
| test times out at 60 s during collect | long test | keep `test.setTimeout(120_000)` in the spec (record mode has no timeout) |
| voice slightly ahead of or behind the picture | `syncOffsetMs` is off for this machine | `pdg calibrate --runs 5`, set the value, `pdg verify-sync` |
| captions too small or too large | `captions.fontSize` (pixels at video size) | change it in `pdg.config.json` or `demos/<name>/demo.config.json`, `pdg run <demo>` (only captions and render re-run) |
| `record: the page viewport is 1920x1080 but the video size is 1280x800` | the spec sets its own viewport (`test.use({ viewport })`) | remove it; set `video.width` and `video.height` in the config instead |
| `record: the browser delivered 800x500 frames for a 1280x800 video` | the screencast frames were scaled down (a trace in record mode does this) | keep `trace: false` (the default) |
| `calibration: no flash was detected` | recording failed to show the flash | run again; check `pdg doctor`; try `--runs 1` headed with `record` on `calibration` |
| `lint` warns `acronym` | all-caps word may be read as a word | add it to `pronunciations` (for example `GSC: 'G S C'`) |
| video shows an old state of the app | `run` cannot see app changes | `pdg run <demo> --from record` |

## Before publishing a video

1. Watch the whole `demo.mp4` with sound, once, start to end.
2. Nothing sensitive on screen (see `docs/security.md`); the trace is never published.
3. Voice and picture match; captions are readable and correct; no frozen frames at the start or end.
4. `pdg lint <demo>` has no unexplained warnings.
5. Commit the spec, `demo.config.json` and config changes. Never commit `.build/`.
