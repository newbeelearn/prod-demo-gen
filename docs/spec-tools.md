# Spec tools: outline, apply, scaffold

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
