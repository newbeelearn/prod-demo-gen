# Captions

`node bin/pdg.js captions <demo>` reads `.build/<demo>/timeline.json` and writes `.build/<demo>/captions.srt`.

Rules
- On-screen text is the scene's `caption` option if you gave one, otherwise the narration text.
- Cues break at sentence ends first, then at commas/semicolons/colons, then between words, so that each cue fits `captions.maxLines` lines of `captions.maxCharsPerLine` characters.
- A scene's audio duration is shared between its cues in proportion to their character counts. The first cue starts when the narration starts and the last one ends when the audio ends.
- Cues shorter than `captions.minCueMs` are merged with a neighbour when the result still fits.
- All cue times include `syncOffsetMs`, so captions stay aligned with the audio that the audio stage places at the same offset.
- Styling (font, size, colours, margin) is applied when the video is rendered; see `captions` in `pdg.config.ts`.

Tuning in `pdg.config.ts`:

```ts
export default defineConfig({
  captions: { maxCharsPerLine: 38, maxLines: 2, minCueMs: 900 },
});
```
