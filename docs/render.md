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
node bin/pdg.js outputs <demo>           # other shapes, GIF, poster, review sheet (docs/outputs.md)
```

- `audio` builds `narration.wav` (24 kHz mono): silence plus each clip at `narrationStartMs + syncOffsetMs`, sample-exact. If you re-synthesize after recording it stops and asks you to record again.
- `render` writes `demo.partial.mp4` and renames it to `demo.mp4` only when ffmpeg succeeded, so a failed render keeps the last good video. `record` does the same with `video.new.webm` and `timeline.new.json`.
- `render` cuts the video at the end of the narration track (the recorded file has about 0.9 s of frozen frames at the end), burns `captions.srt`, adds the narration and encodes H.264 + AAC.
- Caption look: `captions.fontName`, `fontSize` (pixels at the video size), `primaryColour`, `outlineColour`, `borderStyle`, `marginV` in `pdg.config.json`. Colours use the ASS format `&HAABBGGRR`.
- `node bin/pdg.js verify-sync` records a flash-and-beep demo with a synthetic tone and reports how far apart the flash (video) and the tone (audio) are. It should print PASS. If it does not, re-run `calibrate` and update `syncOffsetMs`.

## Camera

The recording notes where every click, typing and select happens (`timeline.json`, `actions`). `render` turns that into a camera that zooms in and pans, and then back out to the whole page:

- `camera.auto` (off by default): zoom in on every action. Turn it on for one demo in `demos/<demo>/demo.config.json` (`{ "camera": { "auto": true } }`) or for all in `pdg.config.json`. A scene opts out with `{ zoom: false }` in its marker (`pdg scene <demo> <id> --zoom off`, or the checkbox in `pdg ui`).
- `demo.focus(locator)` in the spec: a shot of one element, whether `camera.auto` is on or off (see `docs/spec-reference.md`).
- The camera starts moving `camera.transitionMs` before the action so that it arrives with it, stays `camera.holdMs` after the last action (a nearby next action keeps it still, a far one pans) and eases back. `camera.zoom` is the zoom of the automatic shots, `camera.focusZoom` the largest zoom of a focus shot.
- Captions stay where they are; only the page moves. Changing a `camera` setting renders again without recording again. A recording made before this version has no actions: `pdg run <demo> --from record`.

## Frame

`frame.style` puts the page in a window on a background: `browser` (a window with an address bar), `plain` (a window without one) or `none` (default, the page fills the video). The video keeps its size; the page is scaled down to fit inside `frame.padding`.

- `frame.preset`: `snow` (light grey), `ink` (dark), `ocean` (blue) or `sunset` (orange to pink). `frame.background` (one CSS colour, or two separated by a comma for a gradient) and `frame.bar` (`light` or `dark`) replace the preset's.
- The bar shows the address of the recorded page (without the query); `frame.url` shows another text, and `"frame": { "url": "" }` hides it.
- The frame is drawn once as `.build/<demo>/frame-<hash>.png` with the browser pdg records with, and reused until a frame setting changes.

