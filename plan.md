# prd-demo-gen — AI-13 (documentation and sign-off of the AI phase)

**Scope:** two new documents, no code. `docs/ai-quickstart.md` is the whole AI path in one place (what to configure, which commands in which order, what to check by hand, what the tools cannot do). `docs/acceptance-ai.md` is the sign-off form of the AI phase, with the measurements you already took filled in.

**Numbers used (from your runs):** `pdg author` with three goals on the GSC demo: 72.2 s + 6.1 s + 20.5 s = 98.8 s (model `01_qwen35-3.6`, the 35B-A3B model, thinking switched off); the date goal alone: 100.3 s (8 statements); `pdg narrate` on one scene: 15.0 s (including the 2.7 s observation run); first full `pdg run` of that demo: 31.6 s (recording 14.8 s, voice 13.1 s of audio).

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file.
4. Run the Verify command. If the output differs from "Expected", STOP and paste the full output.

Prompts must be run in order.

---

## Prompt 1: docs/ai-quickstart.md

**Context:** The AI path in one document.
**Target File:** `docs/ai-quickstart.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# The AI path in one page

From a URL and a few goals to a narrated video:

```
pdg author  <demo> --url <url> --goal "..." --goal "..."    # operate the page, record the steps, one scene per goal
pdg narrate <demo>                                          # write the narration of every scene from its goal
pdg run     <demo>                                          # voice, recording, captions, video
```

Every step can also be done by hand; the AI commands only write into the spec (`demos/<demo>/<demo>.spec.ts`), which you review with `git diff` and can edit at any time. Details of each command are in `docs/ai.md`; the settings are in `docs/config-reference.md`.

## 1. Configure once

- **Models** (`pdg.config.ts`, or per demo in `demos/<demo>/demo.config.ts`): `ai.narration` is the model that writes the narration and, unless `ai.author.role` says `implementer`, operates the page. Any server with an OpenAI compatible `/v1/chat/completions` works (`baseURL`, `model`). `pdg config-show ai.narration --demo <demo>` prints what a command will really use; `pdg llm-check --role narration --demo <demo>` tests the server.
- **Thinking models:** switch thinking off for these tasks (`ai.narration.extra: { chat_template_kwargs: { enable_thinking: false } }` on llama.cpp servers). With thinking on, answers take minutes and the request may hit `timeoutMs`.
- **Describe the product** in the demo config: `ai: { title: '...', description: '...' }`. Without it the narration prompt says so and the writing is generic (`pdg narrate` prints a warning).
- **Style and length of the narration:** `ai.style` (`concise`, `caption`, `explainer`, `tutorial`, or your own under `ai.styles`), with its own `maxChars` if needed.

## 2. Which model for which job (measured on the GSC demo, CPU server)

| Job | 2B omni model | 35B-A3B model (thinking off) |
|---|---|---|
| `pdg narrate` | good (about 3 s per scene) | good |
| `pdg propose` | good (about 1 minute) | not needed |
| `pdg author`, simple goals ("filter the pages by the word tool") | works, but needs several questions and repeats itself | works, about 6 s |
| `pdg author`, goals with menus, selects and a date picker | did not reach the goal | reached the goal in 7 to 8 questions, about 100 s |

The 2B model is enough for writing and for splitting a recorded test into scenes; use a larger model for `pdg author`. A screenshot of the page did not improve the choices of either model (`--vision screenshot` exists but is off by default).

## 3. Author a demo

```
pdg author gsc-demo --url http://localhost:8000/tools/gsc-insight/app/index.html \
  --goal "set the date range to September 2026, from September 1 to September 30, and turn on compare previous" \
  --goal "filter the pages by the word tool" \
  --goal "open the Countries filter and search for united"
```

or `--goals-file goals.txt` (one goal per line; empty lines and lines starting with `#` are ignored).

- A demo that does not exist is created as a bare demo (`--url` needed); a spec that already has statements needs `--append`, `--after <scene>` or `--replace <scene>` (or the terminal asks). The old spec is saved to `.build/<demo>/spec.before-stitch.ts`. `--dry-run` records without changing the spec.
- The goals run in one browser session, in order. The first goal that is not reached stops the run; what it did is kept with a comment in `.build/<demo>/codegen.ts`.
- **Write the end state into the goal** ("from September 1 to September 30"). The model decides itself when a goal is done, and it can be wrong.
- Logged-in pages: save a storage state with `pdg codegen <demo> --save-storage auth.json` once, then `--load-storage auth.json`. The tool never types passwords.
- Actions on elements whose name contains a destructive word (delete, remove, pay, sign out, ...) are not performed unless the goal contains that word (`ai.author.blockWords`).

## 4. Check the spec (always, 5 minutes)

Open the spec and read it like a recorded test:

1. Does every scene end in the state its goal describes? Read the values (dates, search words, counts) and the order of the steps.
2. Remove or fix what is wrong by hand, or run the goal again on a new demo name and compare.
3. `pdg outline <demo>` shows the statements with their numbers; `npx playwright test demos/<demo>/<demo>.spec.ts` must pass as a normal test.

## 5. Narrate and render

```
pdg narrate <demo> --samples 3          # three alternatives per scene, nothing written
pdg narrate <demo>                      # writes the narration into the markers; review with git diff
pdg run <demo> --draft                  # quick draft; then pdg run <demo> for the final video
```

- `pdg narrate <demo> --rewrite` rewrites scenes that already have a narration, using the old text as the hint.
- `pdg run <demo> --narrate` narrates first, then runs the pipeline.
- To change the narration of one scene, edit it in the spec; `pdg run` then re-runs only what depends on it.

## 6. If you already have a recorded test

```
pdg codegen <demo> --url <url>          # record by hand with Playwright codegen; the steps are stitched into the spec
pdg propose <demo> --apply              # the model splits the steps into scenes (ids and hints)
pdg narrate <demo>
```

`pdg stitch <demo> [file]` does the stitching for any codegen file you recorded yourself.

## 7. What the tools do not do

- No scrolling by themselves (Playwright scrolls an element into view when it acts on it), no drag and drop, no canvas charts, no hover-only menus.
- The model sees the page through its accessibility tree: an element without a name, placeholder or role is listed as `textbox 1`, `combobox 2` and is written with `getByRole(...).nth(...)`; buttons without any name are not offered.
- Elements inside an iframe get an approximate locator (`page.frameLocator('iframe').first()...`) that you may have to adjust.
- Re-recording one scene in an existing demo is not automated: add new scenes with `--after <scene>`, or delete the scene by hand first.

## 8. When something fails

- `pdg config-show ai.narration --demo <demo>`: which server, model and limits are used.
- `... failed: timed out after N s`: raise `timeoutMs` of that role (a thinking model needs minutes).
- `... connect ECONNREFUSED ...`: wrong `baseURL`, or the server is not running.
- The author stops with `the model gave no valid answer`: look at `.build/<demo>/author.json` (the element list of every question and the steps); a bigger model, or a more concrete goal, usually helps.
- More: `docs/ai.md`, section Troubleshooting.
````

**Verify:** `grep -c "^## " docs/ai-quickstart.md` prints `8`.

---

## Prompt 2: docs/acceptance-ai.md

**Context:** The sign-off form of the AI phase. The owner fills in the empty cells, ticks the boxes and signs; this file is committed. The measurements of Phase 1 are in `docs/acceptance.md` (the manual baseline).
**Target File:** `docs/acceptance-ai.md` (new)

**Change 1:**
Identifier: whole file
Instruction: create the file with exactly this content.
````markdown
# AI phase acceptance

The AI path (`docs/ai-quickstart.md`) is accepted when two demos of different types, the GSC feature demo (A) and a tutorial (B), were produced with it and compared with the manual baseline in `docs/acceptance.md`.

## How to produce each demo

1. A new demo name (the demos of Phase 1 stay as they are, for comparison).
2. `pdg author <name> --url <start url> --goal "..." ...` with 3 to 6 goals that describe what the demo shows, each with its end state.
3. Read and, where needed, correct the spec (section 4 of `docs/ai-quickstart.md`).
4. `pdg narrate <name>`; review the narration, edit sentences by hand where needed.
5. `pdg run <name> --draft`, then `pdg run <name>`; watch the final video once with sound.

For demo B set the pace in `demos/<name>/demo.config.ts` (for example `slowMo`, `padMs`, `captions.fontSize`), as in Phase 1; write down every setting.

## Acceptance criteria

For each demo (A and B):
- [ ] `pdg author` reached every goal, or each goal that was not reached is understood and was repeated or fixed by hand
- [ ] I read the spec: every scene ends in the state its goal describes (dates, search words, order of steps)
- [ ] `npx playwright test demos/<name>/<name>.spec.ts` passes as a normal test
- [ ] `pdg narrate <name>` wrote the narration; I reviewed it (and edited what I did not like)
- [ ] `pdg run <name>` finishes without errors and produces `demo.mp4` with voice and burned captions
- [ ] I watched the final video once with sound; voice, captions and actions match
- [ ] I approve the video for use

Overall:
- [ ] The total time of the AI path (author, review, narrate, run) is lower than the manual baseline for the same demo, or the difference is understood and accepted
- [ ] `npm run check` passes
- [ ] `scripts/fresh-clone-check.sh` printed `fresh clone check: OK`
- [ ] The two demos are different in type and both worked with settings only (no tool code changes), or the needed changes were made and re-accepted

## Measurements

Demo A: measured on the GSC demo, November 2026. Cells marked (owner) are filled in by the owner.

| Item | Demo A (GSC) | Demo B (tutorial) |
|---|---|---|
| Model that operates the page (`ai.narration` or `ai.implementer`) | 01_qwen35-3.6 (35B-A3B, thinking off) | (owner) |
| Model that writes the narration | (owner) | (owner) |
| Number of goals | 3 | (owner) |
| `pdg author`, seconds per goal | 72.2, 6.1, 20.5 | (owner) |
| `pdg author`, total seconds | 98.8 | (owner) |
| Goals reached without help | 3 of 3 (after the fix for numbers in goals, see below) | (owner) |
| Statements in the spec | 15 | (owner) |
| Minutes to read and correct the spec | (owner) | (owner) |
| Seconds of `pdg narrate` (all scenes) | 15.0 (one scene) | (owner) |
| Minutes to review and edit the narration | (owner) | (owner) |
| Seconds of the first full `pdg run` | 31.6 | (owner) |
| Number of scenes | 3 | (owner) |
| Manual baseline for the same demo (minutes: markers, narration, runs) | see `docs/acceptance.md` | see `docs/acceptance.md` |
| Total minutes of the AI path | (owner) | (owner) |
| Settings changed in `demo.config.ts` | `ai.title`, `ai.description` | (owner) |
| Problems found (and whether fixed) | the date goal ended on September 3 instead of 30 (the button `30` was cut from the element list; fixed: numbers in the goal count when the list is built); `Page Filters` and similar toggles are clicked again and again when the model is unsure (guard: an action done twice is refused) | (owner) |

Known limits accepted for this phase (`docs/ai-quickstart.md`, section 7): the model decides when a goal is done; no scrolling by itself, drag and drop, canvas charts or hover-only menus; approximate locators inside iframes; re-recording one scene is not automated; the 2B model is not enough for `pdg author` on pages with menus and a date picker.

## Sign-off

- Owner: ______________________
- Date: ______________________
- Demo A approved: [ ]  Demo B approved: [ ]
- Notes: ______________________________________________________________
````

**Verify:** `grep -c "^- \[ \]" docs/acceptance-ai.md` prints `13` (seven criteria for each of A and B are written once, four overall, and the two approvals are on the sign-off line).

---

## Review gate (human)

1. Read `docs/ai-quickstart.md` once from the top as if you were a new user and tell me every place where a command or a flag in it is wrong or missing.
2. Produce demo B with the AI path (a tutorial of your choice) and fill in the `(owner)` cells.
3. When both demos are approved and the boxes are ticked and signed, the AI phase is done.
