# AI phase acceptance

The AI path (`docs/ai-quickstart.md`) is accepted when two demos of different types, the GSC feature demo (A) and a tutorial (B), were produced with it and compared with the manual baseline in `docs/acceptance.md`.

## How to produce each demo

1. A new demo name (the demos of Phase 1 stay as they are, for comparison).
2. `pdg author <name> --url <start url> --goal "..." ...` with 3 to 6 goals that describe what the demo shows, each with its end state.
3. Read and, where needed, correct the spec (section 4 of `docs/ai-quickstart.md`).
4. `pdg narrate <name>`; review the narration, edit sentences by hand where needed.
5. `pdg run <name> --draft`, then `pdg run <name>`; watch the final video once with sound.

For demo B set the pace in `demos/<name>/demo.config.json` (for example `slowMo`, `padMs`, `captions.fontSize`), as in Phase 1; write down every setting.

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
| Settings changed in `demo.config.json` | `ai.title`, `ai.description` | (owner) |
| Problems found (and whether fixed) | the date goal ended on September 3 instead of 30 (the button `30` was cut from the element list; fixed: numbers in the goal count when the list is built); `Page Filters` and similar toggles are clicked again and again when the model is unsure (guard: an action done twice is refused) | (owner) |

Known limits accepted for this phase (`docs/ai-quickstart.md`, section 7): the model decides when a goal is done; no scrolling by itself, drag and drop, canvas charts or hover-only menus; approximate locators inside iframes; re-recording one scene is not automated; the 2B model is not enough for `pdg author` on pages with menus and a date picker.

## Sign-off

- Owner: ______________________
- Date: ______________________
- Demo A approved: [ ]  Demo B approved: [ ]
- Notes: ______________________________________________________________
