# Local web interface: `pdg ui`

```
node bin/pdg.js ui              # http://127.0.0.1:4321/
node bin/pdg.js ui --port 5000
```

The server runs on your machine only. It answers requests for `127.0.0.1`, `localhost` and `[::1]`, refuses requests from other web sites (an `Origin` that is not its own, or `Sec-Fetch-Site: cross-site`) and accepts request bodies only as `application/json`. Ctrl-C stops it and cancels a running job.

Everything the interface changes is a file of the repository (the spec, `pdg.config.json`, `demos/<demo>/demo.config.json`); the CLI and your editor keep working next to it, and `git diff` shows every change. Commands run as `node bin/pdg.js <command>` in a child process, exactly as from the terminal.

## Build the interface

The interface is a separate package in `ui/` (Preact, Zustand, Vite). Build it once, and again after you pull changes to `ui/`:

```
npm --prefix ui install       # first time only
npm run ui:build              # writes ui/dist/, which pdg ui serves
```

Without `ui/dist/`, `/` shows a placeholder page; the API below works either way. To work on the interface itself with live reloading, run `node bin/pdg.js ui` and `npm run ui:dev` side by side and open `http://localhost:5173/` (the dev server passes `/api` on to port 4321).

## Using the interface

- **Left:** the demos; under the selected demo its scenes (grey: silent). `+ New` creates a demo (`pdg new`). The address bar keeps the demo (`#/<demo>`), so a reload opens it again.
- **Middle, Scenes:** every scene marker as a small form (narration, caption, spoken text, pauses, hint for the AI, id), with the recorded steps between them. Save writes only that marker (`pdg scene`); Remove marker deletes the marker and keeps its steps. A marker that `pdg scene` cannot rewrite says why and links to the spec.
- **Middle, Spec:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Middle, Record & AI:** `author` (goals, one per line), `codegen` (records by hand in a browser window on your desktop), `propose` and `narrate`. When the demo has scenes, choose where new steps go.
- **Middle, Run & preview:** `run` with its options, `lint`, and the preview of the last run: the video, the lint warnings and every scene with its audio; the time button jumps the video to the scene.
- **Middle, Settings:** every setting with its description, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, Output:** the live output of the running job, with Cancel, and the earlier jobs of this session with their result.
- **Right:** reserved for the chat of phase 2.

Changes made outside the interface (your editor, the CLI, git) appear by themselves. While a job runs for a demo, its scenes and spec cannot be edited.

## API
All answers are JSON. An error is `{ "error": "<message>" }` with status 400 (bad request), 403 (not local), 404, 409 (conflict or busy), 413, 415 or 500.

| Method and path | Body | Answer |
|---|---|---|
| `GET /api/health` | | `{ ok, root }` |
| `GET /api/schema` | | the JSON schema of the settings (`pdg.config.schema.json`) |
| `GET /api/demos` | | `[{ name, hasSpec, hasConfig, video }]`; `video` is `demo.mp4`, `demo.draft.mp4` or `null` |
| `GET /api/demos/<demo>` | | `{ name, file, text, fileHash, items, scenes, parseError }`: the spec text, its outline items (as `pdg outline --json`) and its scene markers `[{ id, line, editable, fields, reason }]` |
| `PUT /api/demos/<demo>/spec` | `{ text, basedOn }` | `{ fileHash }`; 409 when the file changed since `basedOn` (its `fileHash`), 400 when the text does not parse as a demo spec |
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/demos/<demo>/preview` | | `{ preview }`: narration, durations, timeline, lint issues and video of the last run, or `null` before the first collect |
| `GET /api/demos/<demo>/files/<path>` | | a file of `.build/<demo>/` (video, audio, captions, logs); supports `Range` for seeking |
| `GET /api/config?demo=<demo>` | | `{ global, demo, effective, error }`: the two files as written and the merged settings with API keys masked; `error` when a file is broken |
| `PUT /api/config` | `{ scope: "global" }` or `{ scope: "demo", demo }`, plus `settings` | writes the file (with `$schema` first) and answers like `GET /api/config`; 400 with the invalid settings named |
| `GET /api/jobs` | | `{ current, jobs }` (most recent first, the last 20) |
| `POST /api/jobs` | `{ command, options }` | 202 with the job; 409 while another job runs |
| `GET /api/jobs/<id>` | | the job with its output `lines` |
| `GET /api/jobs/<id>/events` | | server-sent events: `line` (one output line; the earlier lines first), then `end` (the job) |
| `POST /api/jobs/<id>/cancel` | `{}` | `{ cancelled }`; the command and every program it started are stopped |
| `GET /api/watch` | | server-sent events: `change` `{ kind: "spec" \| "config", demo }` when a file changes on disk, `job` when a job starts or ends |

A job is `{ id, command, demo, argv, state, startedAt, endedAt, exitCode, result, error }`; `state` is `running`, `done`, `failed` or `cancelled`; `result` is what the command wrote to `PDG_RESULT` (see `docs/runbook.md`).

While a job runs for a demo, `PUT .../spec` and `POST .../scenes/...` for that demo answer 409.

## Job commands and their options

`demo` is required everywhere. `placement` is `{ "kind": "append" }`, `{ "kind": "after", "scene": "<id>" }` or `{ "kind": "replace", "scene": "<id>" }`. Unknown options are refused.

| command | options (CLI flag) |
|---|---|
| `new` | `url` |
| `run` | `from`, `to`, `force`, `mock`, `draft`, `headed`, `narrate` |
| `lint`, `preview` | |
| `propose` | `apply`, `dryRun` |
| `narrate` | `level`, `dryRun`, `samples`, `regenerate` (list of scene ids), `rewrite`, `instruction`, `caption` |
| `stitch` | `placement`, `dryRun` |
| `codegen` | `url`, `placement`, `noStitch`, `dryRun`, `loadStorage`, `saveStorage` |
| `author` | `url`, `goals` (list, at least one), `steps`, `vision`, `headed`, `loadStorage`, `placement`, `fresh`, `dryRun`, `narrate` |

`codegen` and `author --headed` open a browser window on your desktop, as from the terminal. A command never asks a question: when the spec already has statements, `stitch`, `codegen` and `author` need a `placement`.

Example:

```
curl -s -X POST -H 'content-type: application/json' \
  -d '{"command":"run","options":{"demo":"my-demo","draft":true}}' http://127.0.0.1:4321/api/jobs
curl -sN http://127.0.0.1:4321/api/jobs/<id>/events
```
