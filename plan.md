# prd-demo-gen — E7 Plan (Manual acceptance)

**Scope:** E7 is mostly human work: take two real demos (your GSC demo and a second demo of a different type, a tutorial) through the finished pipeline, fix whatever blocks them, prove that a fresh clone works, and sign off in writing that the AI phase may begin. The model-implemented part is small: a README, a runbook, a fresh-clone check script and the acceptance protocol document. Fixes for blockers found during acceptance are NOT in this file; send me the findings and I will write them as small follow-up prompts (`E7-fixes-N`).
**Exit criteria (from the spec):** two finished videos approved by the owner; fresh-clone setup works; written sign-off "AI phase may begin".

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS.

Prompts must be run in order.

---

## Prompt 1: package.json

**Context:** Add a `check` script (type-check plus all tests) used by the fresh-clone check. Only the `scripts` block changes.
**Target File:** `package.json` (edit)

**Change 1:**
Identifier: the whole `"scripts": { ... }` block (from the line `  "scripts": {` to its closing `  },`)
Instruction: replace the whole block with exactly this.
```json
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "check": "tsc --noEmit && vitest run",
    "pdg": "tsx src/cli.ts"
  },
```

**Verify:** `node -e "const p=require('./package.json'); console.log(Object.keys(p.scripts).join(','))"` → `test,typecheck,check,pdg`

---

## Prompt 2: scripts/fresh-clone-check.sh

**Context:** Proves that the committed repository works on a clean checkout: clones the repo into a temporary folder, installs exactly the locked dependencies (`npm ci`), installs Chromium, runs type-check and all tests, runs `doctor`, and runs the whole pipeline on the small `pipeline-check` demo with the offline mock TTS and a draft render. It only tests what is committed, so it warns about uncommitted changes.
**Target File:** `scripts/fresh-clone-check.sh` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content, then make it executable (`chmod +x scripts/fresh-clone-check.sh`).
```bash
#!/usr/bin/env bash
set -euo pipefail

repo="$(git rev-parse --show-toplevel)"
if [ -n "$(git -C "$repo" status --porcelain)" ]; then
  echo "warning: uncommitted changes are NOT part of this check (it tests the last commit)"
fi
if [ ! -f "$repo/package-lock.json" ] || ! git -C "$repo" ls-files --error-unmatch package-lock.json >/dev/null 2>&1; then
  echo "error: package-lock.json must be committed (npm ci needs it)"
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "cloning $repo into $work"
git clone --quiet "$repo" "$work/prd-demo-gen"
cd "$work/prd-demo-gen"

echo "== npm ci"
npm ci
echo "== playwright chromium"
npx playwright install chromium
echo "== type-check and tests"
npm run check
echo "== doctor"
node bin/pdg.js doctor
echo "== pipeline on the pipeline-check demo (mock TTS, draft render)"
node bin/pdg.js run pipeline-check --mock --draft
test -s .build/pipeline-check/demo.draft.mp4

echo "fresh clone check: OK"
```

**Verify:** `bash -n scripts/fresh-clone-check.sh && echo syntax-ok` → `syntax-ok` (the real run is part of the review gate).

---

## Prompt 3: docs/runbook.md

**Context:** Operations runbook: daily commands, what each artifact is, troubleshooting by symptom, and a pre-publish checklist. Documentation only.
**Target File:** `docs/runbook.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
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
| Look for problems | `node bin/pdg.js lint <demo>` |
| Review page | `node bin/pdg.js preview <demo>`, open `.build/<demo>/preview.html` |
| Re-measure video/timeline offset | `node bin/pdg.js calibrate --runs 5` (then set `syncOffsetMs`) |
| Check audio/video sync | `node bin/pdg.js verify-sync` (expect PASS) |

## Files in `.build/<demo>/`

`run.json` (what the last stage was told), `narration.json` (collect), `audio/*.wav` + `durations.json` (synthesize), `video.webm` + `timeline.json` (record), `captions.srt`, `narration.wav`, `demo.mp4` / `demo.draft.mp4`, `preview.html`, `manifest.json` (skip hashes), `pipeline.log`, `test-results/` (Playwright traces: never share).
Everything in `.build/` can be deleted; `run` recreates it.

## Troubleshooting

| Symptom (message) | Cause | Fix |
|---|---|---|
| `... not found; run "pdg <stage> <demo>" first` | an earlier stage has not run | run that stage or `pdg run <demo>` |
| `TTS request ... failed` | Kokoro is not running | `docker start kokoro`, then `pdg doctor` |
| `record: no audio for scene "x"` | scene added or narration changed after synthesize | `pdg synthesize <demo>` (or `pdg run`) |
| `record: audio for scene "x" is out of date` | narration text, voice, pronunciations or audio settings changed | `pdg synthesize <demo>` |
| `audio for scene "x" changed since recording` | audio was re-synthesized after the recording | `pdg run <demo> --from record` |
| `playwright exited with status 1; no timeline written` | the test itself failed (selector, app not running, date-dependent text) | run `npx playwright test demos/<name>/<name>.spec.ts` and fix the test |
| `the test passed but timeline.json was not written` | the spec does not use the `demo` fixture | import from `../../src/demo-fixture` and add `demo` to the test arguments |
| test times out at 60 s during collect | long test | keep `test.setTimeout(120_000)` in the spec (record mode has no timeout) |
| voice slightly ahead of or behind the picture | `syncOffsetMs` is off for this machine | `pdg calibrate --runs 5`, set the value, `pdg verify-sync` |
| captions too small or too large | `captions.fontSize` (pixels at video size) | change it in `pdg.config.ts` or `demos/<name>/demo.config.ts`, `pdg run <demo>` (only captions and render re-run) |
| recording fails with a trace/screencast conflict | trace and screencast clash | set `trace: false` |
| `calibration: no flash was detected` | recording failed to show the flash | run again; check `pdg doctor`; try `--runs 1` headed with `record` on `calibration` |
| `lint` warns `acronym` | all-caps word may be read as a word | add it to `pronunciations` (for example `GSC: 'G S C'`) |
| video shows an old state of the app | `run` cannot see app changes | `pdg run <demo> --from record` |

## Before publishing a video

1. Watch the whole `demo.mp4` with sound, once, start to end.
2. Nothing sensitive on screen (see `docs/security.md`); the trace is never published.
3. Voice and picture match; captions are readable and correct; no frozen frames at the start or end.
4. `pdg lint <demo>` has no unexplained warnings.
5. Commit the spec, `demo.config.ts` and config changes. Never commit `.build/`.
````

**Verify:** none.

---

## Prompt 4: docs/acceptance.md

**Context:** The acceptance protocol and the sign-off form. The owner fills in the measurements and ticks the boxes; this file is committed. The measurements also become the manual baseline that the AI phase (task A7) is compared against.
**Target File:** `docs/acceptance.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# Phase 1 acceptance

Two demos of different types go through the whole pipeline by hand (no AI): **A** the GSC Insight feature demo, **B** a tutorial ("how to accomplish X").

## How to produce each demo

1. `node bin/pdg.js new <name> --url <start url>` (or copy your codegen test into `demos/<name>/<name>.spec.ts`).
2. Apply `docs/writing-demos.md`: import swap, add `demo` to the arguments, remove `screencast.start/stop`, `showActions`, `subtitle()` helpers and `test.use({ launchOptions })`, add scene markers. Keep `test.setTimeout(...)` if the test is long.
3. `npx playwright test demos/<name>/<name>.spec.ts` must pass as a normal test.
4. Write the narration yourself in the marker lines. Time yourself (see the table below).
5. `node bin/pdg.js run <name> --draft`, review with `preview`, fix, repeat; then `node bin/pdg.js run <name>` for the final video.

Hints for demo A (GSC)
- Put the CSV fixtures in `demos/gsc-insight/fixtures/`.
- Replace the repeated `page.locator('iframe[title="EZ GSC Insight"]').contentFrame()` chain by one constant: `const app = page.frameLocator('iframe[title="EZ GSC Insight"]');` (edit by hand, then use `app.getByRole(...)`).
- Date-dependent steps ("Last 30 Days", button names that contain dates) change over time. Try `await page.clock.setFixedTime(new Date('2026-08-15T10:00:00'));` before `page.goto(...)`; if the app misbehaves, remove it and use stable demo data instead.
- Group the many small actions into 4 to 6 scenes. Narration should be about as long as the actions take (see `lint`: `long-tail`).

Hints for demo B (tutorial)
- Use `demos/<name>/demo.config.ts` to set the pace, for example `defineConfig({ slowMo: 1500, padMs: 800, captions: { fontSize: 32 } })`. Different demo types must work through configuration only. Write down every setting you changed.
- Use `demo.wait(ms)` for deliberate pauses where the viewer needs time to read.

## Acceptance criteria

For each demo (A and B):
- [ ] `pdg run <name>` finishes without errors and produces `demo.mp4` with voice and burned captions
- [ ] I watched the final video once with sound; voice, captions and actions match
- [ ] `pdg lint <name>` is clean, or every warning is understood and accepted
- [ ] Changing one narration sentence and running `pdg run <name>` re-ran only the affected stages (noted below)
- [ ] I approve the video for use

Overall:
- [ ] `pdg verify-sync` printed PASS (three times)
- [ ] `scripts/fresh-clone-check.sh` printed `fresh clone check: OK`
- [ ] The two demos are different in type and both worked with settings only (no tool code changes), or the needed changes were made and re-accepted

## Measurements (the baseline for the AI phase)

| Item | Demo A (GSC) | Demo B (tutorial) |
|---|---|---|
| Minutes to add scene markers |  |  |
| Minutes to write narration |  |  |
| Number of scenes |  |  |
| Number of `pdg run` iterations until approved |  |  |
| Time of one full `pdg run` (seconds) |  |  |
| Time of a re-run after one sentence changed (seconds) |  |  |
| Stages that re-ran after that change |  |  |
| Settings changed in `demo.config.ts` |  |  |
| Problems found (and whether fixed) |  |  |

## Sign-off

Owner: ______________________   Date: ______________

Statement: "Phase 1 (manual pipeline) is accepted. The AI phase may begin."

Signature / initials: ______
````

**Verify:** none.

---

## Prompt 5: README.md

**Context:** Entry point of the repository. Documentation only.
**Target File:** `README.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# prd-demo-gen (`pdg`)

Turns a Playwright test (recorded with `codegen`) plus narration text into a narrated, captioned product demo video (mp4).

```
test spec with demo.scene() markers
   -> collect -> synthesize (TTS) -> record (screencast) -> captions -> audio -> render
   -> .build/<demo>/demo.mp4
```

## Requirements
Linux, Node 24, npm, ffmpeg and ffprobe with libass, Docker (for the Kokoro TTS server).

## Setup
```
npm ci
npx playwright install chromium
docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
node bin/pdg.js doctor
```
Then set `syncOffsetMs` in `pdg.config.ts` (`node bin/pdg.js calibrate --runs 5`) and check it with `node bin/pdg.js verify-sync`.

## Quick start
```
node bin/pdg.js run pipeline-check --mock --draft     # no TTS server needed
node bin/pdg.js new my-demo --url http://localhost:3000/
node bin/pdg.js run my-demo
```

## Documentation
- `docs/workflow.md`: day-to-day workflow
- `docs/writing-demos.md`: turning a codegen test into a demo
- `docs/kokoro-setup.md`, `docs/sync.md`, `docs/captions.md`, `docs/render.md`
- `docs/runbook.md`: commands, files, troubleshooting, pre-publish checklist
- `docs/security.md`: secrets and personal data
- `docs/acceptance.md`: Phase 1 acceptance and sign-off

## Development
`npm run check` (type-check + all tests). `scripts/fresh-clone-check.sh` tests the last commit on a clean clone.
````

**Verify:** none.

---

## Review gate E7 (human)

Part 1: tooling
```
npm run check
git add -A && git commit -m "E7: acceptance tooling and docs"
./scripts/fresh-clone-check.sh
```
Expected: `npm run check` passes (37 test files, 221 tests); the fresh-clone script ends with `fresh clone check: OK`. If it fails, send me the output of the first failing step.

Part 2: demo A (GSC) and demo B (tutorial), following `docs/acceptance.md`.

What I need back from you (any form, short is fine):
1. For each demo: did `run` succeed first time? The exact error text for every failure.
2. Anything you had to work around: selectors, dates, iframes, long tests, timing that felt off.
3. Your impressions of the video: caption size and style (what font size you ended with), pace, whether the pauses (`padMs`) feel right, whether the narration length matched the actions.
4. The filled-in measurement table (rough numbers are fine) and the settings you changed for demo B.
5. Three more `verify-sync` deltas if you changed `syncOffsetMs`.
6. The two spec files (`gsc-insight.spec.ts` with fixtures paths and any private URLs removed, and the tutorial spec) so that I can use real examples in the AI-phase fixtures (E8 and A2).
7. For demo B: what app or flow it demonstrates, so I can judge whether it is representative.

I will turn every finding into small fix prompts. When both demos are approved and the checkboxes in `docs/acceptance.md` are ticked and signed, Phase 1 is done.

E8 (outline and apply tools, the AST-based step that the AI phase needs) does not depend on this acceptance, so I can write it while you are testing. Tell me when you want it.
