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

- **Demos (home):** every demo as a card with its video, if it has one. **New demo** creates one (`pdg new`). The logo at the top left comes back here. The address bar keeps the open demo (`#/<demo>`), so a reload opens it again.
- **Top bar:** the demo (a list to switch demos), **Scenes | Code**, the pipeline, the job pill, **Render**, the theme and Settings. The pipeline shows each stage of `pdg run` (green: up to date, amber: out of date, grey: not run; the tooltip says why, as `pdg status`); clicking a stage that is not up to date runs only as far as that stage (`pdg run --to <stage>`), for example the audio. **Render** runs `pdg run`; its arrow opens the options (quick draft, mock voice, narrate first, show the browser, re-run every stage, from and to) and **Lint**. The sun/moon button switches between the light and the dark theme; the choice is kept in this browser.
- **Left, scene list:** the scenes of the demo with their narration, length, voice and lint warnings. Click a scene to edit it. **Add** opens Add scenes; **AI** shows a scene proposal or inserts the markers (`pdg propose`) and opens **Write narration…** (`pdg narrate`, with the evidence level, alternatives and the scenes to rewrite). The panel collapses to a rail of scene numbers (a dot marks a scene with a warning); the choice is kept in this browser.
- **Middle, Scenes:** the preview of the last run (the video, a timeline of the scenes that jumps the video to a scene, and the lint warnings), then the selected scene. Narration comes first; under it the audio of a narrated scene, one row for the clip and its voice and one for the actions: **Redo audio** makes the clip again even if nothing changed (`pdg run --to synthesize --redo-audio <id>`), **Rewrite narration…** and **Write caption…** take an optional instruction (`pdg narrate --regenerate <id> --instruction ...`, with `--caption` for the caption). These run as jobs and never render; the pipeline then shows what is out of date. Then the caption, and folded away the spoken text, voice, delay, pause, hint for the AI and **Zoom in on the actions of this scene** (unticked writes `zoom: false`; it matters when `camera.auto` is on in Settings). The recorded steps of the scene follow as readable rows (Open, Do, Type, Check, Wait, Code); **Redo steps…** opens Add scenes set to replace the steps of this scene, with its hint for the AI as the goal (`pdg author --replace <id>`), and **Add scene after…** opens it set to add after this scene (`--after <id>`). Redoing steps takes one goal, which becomes the scene's new hint. Both buttons wait until you Save or Undo, and while a job runs for the demo. Unsaved edits show a bar with **Undo** and **Save**; Save writes only that marker (`pdg scene`). With unsaved edits (a new voice, say) Redo audio reads **Save and redo audio** and saves them first; the two text actions wait until you Save or Undo. **Remove marker** deletes the marker and keeps its steps. The Voice field, and `tts.voice` in Settings, suggest the voices your speech server lists (`GET <tts.baseURL>/audio/voices`, as Kokoro-FastAPI offers); without such a list, type the name. A marker that `pdg scene` cannot rewrite says why and links to the code.
- **Middle, Outputs (under the scene):** what was made besides the main video (other shapes, GIF, poster), as links, the warnings of the review, and the review sheet: one picture per scene with its narration, marked **check this** when the vision model thinks it does not fit. **Choose outputs** edits the shapes (name, shape, **Cut from the recording** with crop or whole page, or **Record again in this shape** with its window and **Phone**), GIF, poster, review sheet and the vision check, and saves them in `demo.config.json`. **Make outputs** runs the pipeline up to `outputs` (`pdg run --to outputs`). See `docs/outputs.md`.
- **Add scenes:** **Describe it** (`pdg author`: goals, one per line, each becomes a scene) or **Record it yourself** (`pdg codegen`: records by hand in a browser window on your desktop), where the new steps go (at the end, after a scene, or instead of the steps of a scene), and under **More options** the rest of their options.
- **Middle, Code:** the whole spec file as text. Save is refused when the file changed on disk since you opened it; the page then offers to load the file from disk.
- **Settings (gear):** every setting with its description, by section, with search, for this demo (`demo.config.json`) or for all demos (`pdg.config.json`). An empty field is inherited and shows the value in use in grey; only the values you set are written.
- **Bottom, jobs:** the job pill in the top bar shows the running job and opens the drawer: the jobs of this session on the left, the live output of the chosen one on the right, with Cancel and its result. The result of a job also shows as a message at the bottom right. When the test failed, a red box above the output says why: the scene, the line and statement, the error, what covered the element, a screenshot of the page (click it for full size) and **Page text**; **Show scene** opens that scene, where **Redo steps with AI…** records its steps again.
- **Right, Assistant:** talk with the model about the open demo. It reads the scenes and the pipeline status and changes narrations, captions, pauses and voices by itself; recording a scene, adding a scene, making audio and running the pipeline wait for **Run it** or **Don't**. After a change it says which stages are out of date instead of running them, so you can try audio first and render later. A message written instead counts as Don't. Each tool call shows as one line (✓ done, ✗ failed or not run); click it for the result. While it works, **Stop** cancels the answer and the job it started. **Thinking** lets the model think first (slower; its reasoning is folded above the answer); **Show browser** opens the browser window when it records or renders. The panel collapses to a rail with a badge for actions that wait for you. The chat is kept per demo in this browser (IndexedDB), so it is still there after a reload; the **···** menu has **Export** (a JSON file), **Import** (replaces the chat of the open demo with such a file) and **Clear**. Clearing the site data of the browser deletes the chats too.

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
| `POST /api/demos/<demo>/scenes/<id>` | `{ narration?, silent?, caption?, tts?, voice?, padMs?, offsetMs?, ai?, clear?: ["caption", ...], rename?, remove? }` | runs `pdg scene`; `{ result, detail }` with the new demo detail |
| `GET /api/voices?demo=<demo>` | | `{ voices, error }`: the voices the speech server of the demo's settings lists; an empty list with the reason when it lists none |
| `GET /api/demos/<demo>/status` | | `{ stages: [{ stage, state, reason }] }`: `state` is `done`, `stale` or `not-run`, as `pdg status`; nothing is run |
| `GET /api/demos/<demo>/outputs` | | `{ outputs }`: `outputs/outputs.json` (`{ from, items: [{ kind, name, file, aspect?, mode? }], review, warnings }`), or `null` before the outputs stage ran |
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
| `POST /api/chat` | `{ demo, messages, decisions?, thinking?, headed?, role? }` | server-sent events in the answer (see "Chat" below); 400 for a bad body, 409 while another chat answer runs |
| `POST /api/chat/cancel` | `{}` | `{ cancelled }`; stops the running chat answer and the job it started |

A job is `{ id, command, demo, argv, state, startedAt, endedAt, exitCode, result, error }`; `state` is `running`, `done`, `failed` or `cancelled`; `result` is what the command wrote to `PDG_RESULT` (see `docs/runbook.md`).

While a job runs for a demo, `PUT .../spec` and `POST .../scenes/...` for that demo answer 409.

## Job commands and their options

`demo` is required everywhere. `placement` is `{ "kind": "append" }`, `{ "kind": "after", "scene": "<id>" }` or `{ "kind": "replace", "scene": "<id>" }`. Unknown options are refused.

| command | options (CLI flag) |
|---|---|
| `new` | `url` |
| `run` | `from`, `to`, `force`, `mock`, `draft`, `headed`, `redoAudio` (list of scene ids), `narrate` |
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

## Chat

The chat (phase 2) lets the model change one demo through the tools in `src/ai/chat-tools.ts`. The server keeps no conversation: the client sends the whole history with every request and stores the new messages it gets back.

Body of `POST /api/chat`:

- `demo`: the demo the chat works on.
- `messages`: the conversation, oldest first. A message is `{ role: "user", content }`, `{ role: "assistant", content, tool_calls?, reasoning? }` or `{ role: "tool", content, tool_call_id }`, as the events delivered them. The last message is a user message, or the assistant message whose actions wait for a decision.
- `decisions`: `{ "<tool call id>": true | false }` for the actions that wait for approval.
- `thinking`: `off` (default), `on` or `config` (as set in `chat_template_kwargs` of the settings).
- `headed`: `true` shows the browser window when a tool records steps or renders the video.
- `role`: `narration` (default) or `implementer`: which model settings (`ai.narration` or `ai.implementer`) the chat uses.

The answer is a stream of server-sent events:

| event | data |
|---|---|
| `message` | `{ message }`: a new assistant or tool message; append it to the history |
| `tool` | `{ id, name }`: a tool call starts |
| `log` | `{ id, line }`: an output line of the job a tool call started |
| `end` | `{ state, pending, error }`: `state` is `done`, `needs-approval`, `cancelled` or `failed`; `pending` lists the calls `[{ id, name, arguments }]` that wait for approval |

How a turn runs: the server sends the history to the model, with a system prompt that names the product and lists the current scenes. When the model calls tools, the server runs them and sends the results back to the model, until the model answers in text (at most 8 rounds). Reads (`list_scenes`, `show_scene`, `pipeline_status`) run in the server; `set_narration`, `set_caption`, `set_pause`, `remove_scene` and `set_voice` with a scene run `pdg scene` (`set_voice` without a scene writes `tts.voice` into `demos/<demo>/demo.config.json`; the voice `default` removes the scene's voice or the demo's setting); `rewrite_narration` and `write_caption` run `pdg narrate --regenerate <scene> --instruction ...` (with `--caption` for the caption) as a job.

`reauthor_scene` (`pdg author --replace <scene>`), `add_scene` (`pdg author --after <scene>` or `--append`), `regenerate_audio` (`pdg run --to synthesize`, with `--redo-audio <scene>` when a scene is named) and `run_demo` (`pdg run`, with `--draft`, `--from` and `--to` when asked) take minutes, so the turn ends with `needs-approval` instead. The client shows the pending calls and sends the same history again with `decisions`. Approved calls run as jobs, refused ones get the answer "Not run: the user declined this action.", and the model continues. A user message sent instead of a decision counts as a refusal. Jobs started by the chat show in `GET /api/jobs` like any other job; while another job runs, a tool that needs a job answers with an error that the model reads.

A tool that fails (unknown scene, bad arguments, a failed job) does not end the turn: the model gets the error as the tool result and can try again or ask. One chat answer runs at a time. `POST /api/chat/cancel`, or closing the connection, stops it; a tool call that was running gets the answer "Stopped: the user cancelled the chat.".
