# Outputs: other shapes, GIF, poster and review sheet

After `render` makes `demo.mp4`, the `outputs` stage makes what the `outputs` and `review` settings ask for. They are off by default. Set them for one demo in `demos/<demo>/demo.config.json` (or for all demos in `pdg.config.json`), or with **Choose outputs** in `pdg ui`.

```json
{
  "outputs": {
    "formats": [
      { "name": "vertical", "aspect": "9:16" },
      { "name": "square", "aspect": "1:1", "fit": "pad" },
      { "name": "phone", "aspect": "9:16", "mode": "record", "mobile": true }
    ],
    "gif": { "enabled": true },
    "poster": { "enabled": true }
  },
  "review": { "sheet": true, "vision": true }
}
```

`pdg run <demo>` runs the stage after `render`. `pdg outputs <demo>` runs it on its own (`--draft` to make them from `demo.draft.mp4`, `--headed` to watch a format being recorded). Everything is written to `.build/<demo>/outputs/`, which `outputs.json` lists. Each output is made again only when what it is made from has changed. An output that the settings no longer ask for is deleted.

## Other shapes (`outputs.formats`)

Each format is one more video, `outputs/<name>.mp4` (`<name>.draft.mp4` with `--draft`), with the same narration and captions.

| Field | Default | Meaning |
|---|---|---|
| `name` | (required) | kebab-case, not `demo`; the file name |
| `aspect` | `9:16` | width:height, for example `9:16`, `1:1`, `4:5`, `16:9` |
| `mode` | `reframe` | `reframe`: cut from the main recording (no new recording). `record`: the spec is recorded again in a window of this shape, so the page shows its own layout for that size |
| `fit` | `crop` | how a reframed video fills the shape. `crop`: the part of the page in that shape, moving to each action (with `camera.auto` it also zooms). `pad`: the whole page, smaller, inside the frame (`frame.style`) or on black, with the captions below it |
| `width` | the long side of the main video | width of the picture in px (the height follows from `aspect`) |
| `viewport` | 960 px on the long side, in the shape | `record` only: the window size `{ "width": 390, "height": 844 }` |
| `mobile` | `false` | `record` only: record as a phone (touch events and the page's mobile viewport rules) |

- Reframing is fast and needs nothing else. With `fit: crop`, the start is the first action. The picture pans to a far action and stays still for a near one. `demo.focus()` shots and the automatic zoom work as in the main video.
- Recording again takes as long as the main recording and uses the same narration audio, so the scenes keep their timing. It lives in `.build/<demo>/takes/<name>/` (video, timeline, captions, narration track). While a format is recorded, the spec can tell which one it is from `process.env.PDG_OUTPUT`. It holds the format's name, and it is empty for the main video. Use it when a phone layout needs another step, for example opening a menu:
  ```ts
  if (process.env.PDG_OUTPUT === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
  ```
- Captions grow with the height of the picture. In a narrower shape they keep their size relative to its width, so a line fits.
- The frame (`frame.style`) is drawn around `fit: pad` videos. A `crop` video fills the whole picture.

## GIF and poster

- `outputs.gif.enabled` makes `outputs/demo.gif`: a silent loop, `outputs.gif.width` px wide at `outputs.gif.fps`. It runs from the start for at most `outputs.gif.maxSeconds`, or covers only the scene named by `outputs.gif.scene`.
- `outputs.poster.enabled` makes `outputs/poster.png`: one frame of the video, at `outputs.poster.atMs`, or at the end of `outputs.poster.scene`. Without either, it is the end of the last scene that has an action.

## Review sheet

`review.sheet` takes one picture per scene, shortly before the scene ends, into `outputs/review/<scene>.jpg`. Each picture appears next to its narration in `pdg ui` (under **Outputs**) and in `outputs/review.html`. This lets you check every scene at a glance.

`review.vision` also sends each picture and its narration to the vision model (`ai.vision`). It asks whether the picture shows what the narration says. A mismatch is a warning (`review: scene "<id>": ...`) in the run output, the job result and the studio, never an error. When the model cannot be reached, the sheet is still made and one warning says the check did not run. A scene is checked again only when its picture or narration changed. Check the model with `pdg llm-check --role vision --image <file>`.
