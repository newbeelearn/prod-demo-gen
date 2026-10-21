#!/usr/bin/env bash
set -euo pipefail

out="fixtures/media"
mkdir -p "$out"

ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=440:duration=1" -ar 24000 -ac 1 "$out/tone-1s.wav"
ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=660:duration=2" -ar 24000 -ac 1 "$out/tone-2s.wav"
ffmpeg -y -loglevel error -f lavfi -i "testsrc=size=1280x800:rate=25:duration=20" \
  -c:v libvpx -b:v 1M -pix_fmt yuv420p "$out/sample-20s.webm"

echo "fixtures written to $out"