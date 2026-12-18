# Driving pdg from an agent, and the demo evals

## The skill

`.claude/skills/pdg-demo/SKILL.md` tells a coding agent how to make a demo video with pdg. It covers checking the machine, creating the demo and its steps, drafting and fixing, the looks and outputs, and the final render. In this repository it is picked up by itself. Elsewhere, copy the folder into the project's `.claude/skills/` (or `~/.claude/skills/`) and keep a checkout of pdg next to it.

## What an agent reads

- **`PDG_RESULT=<file>`** on any command writes its result as JSON (see `docs/runbook.md`). A failure carries a stable `code` and, when there is an obvious one, the command to run `next`:
  ```json
  { "ok": false, "error": ".../video.webm not found; run \"pdg record shop\" first", "code": "missing-input", "next": "pdg record shop" }
  ```
  The codes are `missing-input`, `test-failed` (with `result.diagnostics`), `settings-invalid`, `speech-server`, `model-server`, `model-answer`, `tool-missing`, `usage` (a wrong command line) and `failed`. Their meanings are in `pdg capabilities --json`.
- **`pdg doctor --json`** prints `{ ok, checks: [{ id, name, ok, required, detail }] }` with the ids `node`, `ffmpeg`, `ffprobe`, `libass`, `browser` and `tts`. Its exit code is 1 when a required check fails.
- **`pdg capabilities --json`** lists every command with its arguments and options, the pipeline stages, the error codes and the shape of the result.

## Demo evals

`evals/demos.txt` names the demos that check pdg against live sites, one per line. Each is a normal demo in `demos/<name>/`. `pdg eval demos [names...]` records each of them in turn with `pdg run --mock` (the speech server is used with `--real-speech`, and `--draft` makes quick renders). It prints a report: passed, failed with the error code, or skipped when the spec is missing. `--report <file>` also writes the report to a file. The command fails when a demo failed.

The **Demo evals** GitHub workflow (`.github/workflows/demo-evals.yml`) runs `pdg eval demos` every Monday and on demand (Actions > Demo evals > Run workflow, optionally with demo names and draft). It installs ffmpeg and Chromium, puts the report in the run summary, and uploads the videos, outputs, failure reports and pipeline logs for 14 days. The recordings use public pages and mock speech, so the workflow needs no secrets.
