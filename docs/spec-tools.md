# Spec tools: outline, apply, scaffold, scene

These commands work on `demos/<demo>/<demo>.spec.ts`. The spec must import the demo fixture and contain exactly one `test(...)` with a function body.

## outline

```
node bin/pdg.js outline <demo>          # [index] anchor Lline summary
node bin/pdg.js outline <demo> --json   # { fileHash, items: [{ index, line, kind, markerId, text, summary, hash, anchor }] }
```

Statements of the test body are numbered from 0 (existing `demo.scene` markers count too). The anchor of a statement is `<occurrence>:<hash>`: the hash comes from the statement text only (whitespace ignored), the occurrence number counts identical statements, for example `2:a3f9c1` is the second statement whose hash starts with `a3f9c1`. Anchors do not change when other lines are added or removed.

## apply

```
node bin/pdg.js apply <demo> edits.json [--dry-run]
```

`edits.json` is an array, or an object with a check against the outline:

```json
{
  "basedOn": "3b1f0a9c4d2e",
  "edits": [
    { "insertBefore": 0, "id": "intro", "narration": "First, we open the tool." },
    { "before": "2:a3f9c1", "id": "filters", "narration": "Now we filter.", "caption": "Filtering", "padMs": 600 }
  ]
}
```

- Each edit has exactly one of `insertBefore` (statement index; the number of statements appends at the end) or `before` (an anchor from the outline; the hash part may be shortened to 4 characters).
- Optional fields: `narration` (omit for a silent scene), `caption`, `tts`, `padMs`, `offsetMs`. `id` is kebab-case and unique, also against existing markers.
- `basedOn` is the `fileHash` printed by `outline --json`; if the spec changed since, nothing is applied.
- Indexes and anchors refer to the file as it was before the apply; edits at the same position keep their order.

The tool only inserts `await demo.scene(...)` lines (above the target statement, above directly attached own-line comments, with the file's indentation and line ending). Existing text is never changed. The one other change: `demo` is added to the destructured parameters of the test callback when it is missing. If any edit is invalid, nothing is written and every problem is listed. Statements that share a line cannot be targeted (put each statement on its own line, codegen already does).

## scaffold

```
node bin/pdg.js scaffold <demo> --every 5 [--dry-run]
```

Inserts silent markers `step-1`, `step-2`, ... before every 5th statement (existing markers reset the count). Fill in the narration afterwards by editing the marker lines.

## scene

```
node bin/pdg.js scene <demo> <id> --narration "New text."       # change the narration
node bin/pdg.js scene <demo> <id> --silent                       # no narration
node bin/pdg.js scene <demo> <id> --caption "Shown" --tts "Spoken" --pad-ms 600 --offset-ms 200 --ai "hint"
node bin/pdg.js scene <demo> <id> --clear caption,tts            # remove options (caption, tts, padMs, offsetMs, ai, zoom)
node bin/pdg.js scene <demo> <id> --zoom off                     # no automatic zoom in this scene (--zoom on removes the option)
node bin/pdg.js scene <demo> <id> --rename new-id
node bin/pdg.js scene <demo> <id> --remove                       # delete the marker; its statements join the scene before it
```

Changes one `await demo.scene(...)` marker and nothing else; options that are not named keep their values. `--dry-run` prints the resulting spec. The marker is rewritten on one line. A marker whose narration or options are not plain values (a variable, an `ai` object with `hint`/`context`/`instructions`, a spread) is refused with `edit it by hand`.

## Recording and stitching: `pdg codegen` and `pdg stitch`

```
pdg codegen <demo> --url <url>      # new demo: creates a bare spec, records, stitches the recording in
pdg codegen <demo>                  # existing demo: records from the page.goto URL of the spec
pdg codegen <demo> --no-stitch      # record only; the file stays in .build/<demo>/codegen.ts
pdg stitch <demo> [file]            # stitch a codegen file (default .build/<demo>/codegen.ts), also one you recorded yourself
```

`pdg codegen` runs Playwright's own `codegen` with `--target=playwright-test`, the viewport of the demo (`video.width` x `video.height`) and the output file `.build/<demo>/codegen.ts`. `--load-storage <file>` starts logged in with a storage state, `--save-storage <file>` saves one when you close the browser, and `--arg <value>` (repeatable) passes anything else to Playwright. Running `npx playwright codegen` yourself and pasting by hand keeps working.

Stitching copies the statements of the recorded test into the spec, exactly as they are (only the indentation is adjusted), and changes nothing else. A recorded `page.goto(...)` is left out when the spec already opens a page. The old spec is saved to `.build/<demo>/spec.before-stitch.ts` first; `--dry-run` prints the result and writes nothing. Where the statements go:

- `--append`: before `await demo.end()` (or the end of the test).
- `--after <scene>`: at the end of that scene.
- `--replace <scene>`: replaces the statements of that scene; its marker stays.
- No flag: a spec without real statements (only `page.goto`, markers, `demo.wait`, `demo.end`) gets the statements appended; otherwise the terminal asks with a numbered list (`q` cancels), and without a terminal the command stops and names the three flags.

`replace` cannot be done safely when the last statement of the scene shares its line with other code; the command says so and changes nothing. `codegen` always starts a fresh browser at the start URL, so re-recording a scene that is deep in the flow means clicking through the earlier steps again (or start logged in with `--load-storage`).

The AI path: `pdg codegen <demo> --url <url>`, `pdg propose <demo> --apply`, `pdg narrate <demo>`, `pdg run <demo>`.
