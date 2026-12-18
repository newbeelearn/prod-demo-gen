# Audio track and render

Pipeline order for one demo:

```
node bin/pdg.js collect <demo>
node bin/pdg.js synthesize <demo>
node bin/pdg.js record <demo>
node bin/pdg.js captions <demo>
node bin/pdg.js audio <demo>
node bin/pdg.js render <demo>            # final: .build/<demo>/demo.mp4
node bin/pdg.js render <demo> --draft    # quick 640 px preview: demo.draft.mp4
node bin/pdg.js render <demo> --dry-run  # print the ffmpeg command only
```

- `audio` builds `narration.wav` (24 kHz mono): silence plus each clip at `narrationStartMs + syncOffsetMs`, sample-exact. If you re-synthesize after recording it stops and asks you to record again.
- `render` writes `demo.partial.mp4` and renames it to `demo.mp4` only when ffmpeg succeeded, so a failed render keeps the last good video. `record` does the same with `video.new.webm` and `timeline.new.json`.
- `render` cuts the video at the end of the narration track (the recorded file has about 0.9 s of frozen frames at the end), burns `captions.srt`, adds the narration and encodes H.264 + AAC.
- Caption look: `captions.fontName`, `fontSize` (pixels at the video size), `primaryColour`, `outlineColour`, `borderStyle`, `marginV` in `pdg.config.json`. Colours use the ASS format `&HAABBGGRR`.
- `node bin/pdg.js verify-sync` records a flash-and-beep demo with a synthetic tone and reports how far apart the flash (video) and the tone (audio) are. It should print PASS. If it does not, re-run `calibrate` and update `syncOffsetMs`.
