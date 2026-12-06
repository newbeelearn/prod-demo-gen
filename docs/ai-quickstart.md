# The AI path in one page

From a URL and a few goals to a narrated video:

```
pdg author  <demo> --url <url> --goal "..." --goal "..."    # operate the page, record the steps, one scene per goal
pdg narrate <demo>                                          # write the narration of every scene from its goal
pdg run     <demo>                                          # voice, recording, captions, video
```

Every step can also be done by hand; the AI commands only write into the spec (`demos/<demo>/<demo>.spec.ts`), which you review with `git diff` and can edit at any time. Details of each command are in `docs/ai.md`; the settings are in `docs/config-reference.md`.

## 1. Configure once

- **Models** (`pdg.config.json`, or per demo in `demos/<demo>/demo.config.json`): `ai.narration` is the model that writes the narration and, unless `ai.author.role` says `implementer`, operates the page. Any server with an OpenAI compatible `/v1/chat/completions` works (`baseURL`, `model`). `pdg config-show ai.narration --demo <demo>` prints what a command will really use; `pdg llm-check --role narration --demo <demo>` tests the server.
- **Thinking models:** switch thinking off for these tasks (`"ai": { "narration": { "extra": { "chat_template_kwargs": { "enable_thinking": false } } } }` on llama.cpp servers). With thinking on, answers take minutes and the request may hit `timeoutMs`.
- **Describe the product** in the demo config: `"ai": { "title": "...", "description": "..." }`. Without it the narration prompt says so and the writing is generic (`pdg narrate` prints a warning).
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
- With `--append`, `--after` or `--replace` the spec is first replayed up to that point, so the goals start where the new steps go. `--replace <scene> --goal "..."` re-records one scene in place (one goal). `--fresh` starts from the URL instead.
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
- `pdg narrate <demo> --regenerate <scene> --instruction "shorter"` rewrites one scene with an instruction; add `--caption` to write only the on-screen caption.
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
