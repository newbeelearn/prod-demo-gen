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
