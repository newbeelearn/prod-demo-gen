# Timing and sync

- `t0` is `Date.now()` right after the fixture's `screencast.start()` resolves. Every time in `timeline.json` is milliseconds since `t0`.
- Audio drives pacing: a narrated scene is held until `offsetMs + audio length + padMs` has passed since the scene started. If the actions take longer than the audio, there is no hold.
- The video is a constant frame rate file (`video.fps`, default 30). What you see in the video is slightly later than the timeline says while the page is animating (about +60 to +75 ms on the reference machine). `syncOffsetMs` is that difference: video position = timeline time + `syncOffsetMs`. The audio stage places each clip at `startMs + offsetMs + syncOffsetMs`.
- The video file keeps about 0.9 s of frozen frames after the recording stops. The render stage cuts the video at the end of the last scene, so this does not matter.

## Calibrating

```
node bin/pdg.js calibrate --runs 5
```

It records a built-in animated page with one red flash, finds the flash in the video and prints the offset for each run plus a suggested median. Put the median into `pdg.config.json`:

```json
{
  "$schema": "./pdg.config.schema.json",
  "syncOffsetMs": 70
}
```

Re-run calibration after changing the machine, the Playwright version, `video.fps` or the browser. Runs should agree within about one frame (33 ms at 30 fps).

## Common record errors

- `no audio for scene ... run "pdg synthesize"`: collect and synthesize first.
- `audio for scene ... is out of date`: the narration text, voice, pronunciations or audio settings changed after the last synthesize; run `pdg synthesize <demo>` again.
- `record: the browser delivered 800x500 frames for a 1280x800 video`: keep `trace: false` (the default). A Playwright trace caps the screencast frame size at about 800x500 and causes gray margins in the video.
