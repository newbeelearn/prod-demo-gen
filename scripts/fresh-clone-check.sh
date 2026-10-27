#!/usr/bin/env bash
set -euo pipefail

repo="$(git rev-parse --show-toplevel)"
if [ -n "$(git -C "$repo" status --porcelain)" ]; then
  echo "warning: uncommitted changes are NOT part of this check (it tests the last commit)"
fi
if [ ! -f "$repo/package-lock.json" ] || ! git -C "$repo" ls-files --error-unmatch package-lock.json >/dev/null 2>&1; then
  echo "error: package-lock.json must be committed (npm ci needs it)"
  exit 1
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "cloning $repo into $work"
git clone --quiet "$repo" "$work/prd-demo-gen"
cd "$work/prd-demo-gen"

echo "== npm ci"
npm ci
echo "== playwright chromium"
npx playwright install chromium
echo "== type-check and tests"
npm run check
echo "== doctor"
node bin/pdg.js doctor
echo "== pipeline on the pipeline-check demo (mock TTS, draft render)"
node bin/pdg.js run pipeline-check --mock --draft
test -s .build/pipeline-check/demo.draft.mp4

echo "fresh clone check: OK"
