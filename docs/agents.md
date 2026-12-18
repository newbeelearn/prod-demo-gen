# Driving pdg from an agent, and the demo evals

## The skill

`skills/pdg-demo/SKILL.md` tells a coding agent how to make a demo video with pdg. It covers checking the machine, creating the demo and its steps, drafting and fixing, the looks and outputs, and the final render. pdg does not load it. To use it, copy the folder into the `.claude/skills/` folder of a project, or into `~/.claude/skills/` (see `skills/README.md`). The agent runs pdg from your pdg checkout, so tell it where that checkout is.

## What an agent reads

- **`PDG_RESULT=<file>`** on any command writes its result as JSON (see `docs/runbook.md`). A failure carries a stable `code` and, when there is an obvious one, the command to run `next`:
  ```json
  { "ok": false, "error": ".../video.webm not found; run \"pdg record shop\" first", "code": "missing-input", "next": "pdg record shop" }
  ```
  The codes are `missing-input`, `test-failed` (with `result.diagnostics`), `settings-invalid`, `speech-server`, `model-server`, `model-answer`, `tool-missing`, `usage` (a wrong command line) and `failed`. Their meanings are in `pdg capabilities --json`.
- **`pdg doctor --json`** prints `{ ok, checks: [{ id, name, ok, required, detail }] }` with the ids `node`, `ffmpeg`, `ffprobe`, `libass`, `browser` and `tts`. Its exit code is 1 when a required check fails.
- **`pdg capabilities --json`** lists every command with its arguments and options, the pipeline stages, the error codes and the shape of the result.

## Demo evals

`evals/demos.txt` names the demos that check pdg against live sites, one per line. Each is a normal demo in `demos/<name>/`. Run `pdg eval demos [names...]` on your own machine, for example before a release or after a change to recording or rendering. It records each demo in turn with `pdg run --mock` (`--real-speech` uses the speech server instead, and `--draft` makes quick renders). It prints a report: passed, failed with the error code, or skipped when the spec is missing. `--report <file>` also writes the report to a file. The command fails when a demo failed. The videos and any failure reports stay in `.build/<demo>/`.
