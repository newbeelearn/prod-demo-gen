# prd-demo-gen (`pdg`)

Turns a Playwright test (recorded with `codegen`) plus narration text into a narrated, captioned product demo video (mp4).

```
test spec with demo.scene() markers
   -> collect -> synthesize (TTS) -> record (screencast) -> captions -> audio -> render
   -> .build/<demo>/demo.mp4
```

## Requirements
Linux, Node 24, npm, ffmpeg and ffprobe with libass, Docker (for the Kokoro TTS server).

## Setup
```
npm ci
npx playwright install chromium
docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
node bin/pdg.js doctor
```
Then set `syncOffsetMs` in `pdg.config.ts` (`node bin/pdg.js calibrate --runs 5`) and check it with `node bin/pdg.js verify-sync`.

## Quick start
```
node bin/pdg.js run pipeline-check --mock --draft     # no TTS server needed
node bin/pdg.js new my-demo --url http://localhost:3000/
node bin/pdg.js run my-demo
```

## Documentation
- `docs/workflow.md`: day-to-day workflow
- `docs/writing-demos.md`: turning a codegen test into a demo
- `docs/kokoro-setup.md`, `docs/sync.md`, `docs/captions.md`, `docs/render.md`
- `docs/runbook.md`: commands, files, troubleshooting, pre-publish checklist
- `docs/security.md`: secrets and personal data
- `docs/acceptance.md`: Phase 1 acceptance and sign-off

## Development
`npm run check` (type-check + all tests). `scripts/fresh-clone-check.sh` tests the last commit on a clean clone.
