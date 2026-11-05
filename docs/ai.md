# AI input and observe

## What the AI steps will use

| Level | Where it lives |
|---|---|
| The product | `ai.title`, `ai.description`, `ai.context`, `ai.style` in `pdg.config.ts` |
| One demo | the same settings in `demos/<name>/demo.config.ts` |
| One scene | the `ai` option of `demo.scene(...)` in the spec (`hint`, `context`, `instructions`) |
| What is on screen | captured by `pdg observe`: screenshots and page text at every scene boundary |

The spec is the single source of truth: nothing AI-related is kept in a separate file.

## The ai option

```ts
await demo.scene('dates', null, { ai: 'Change the range to September and compare with the previous period' });
```

A string is the hint. The object form adds `context` (facts for this scene) and `instructions` (steering for this scene only). The option is ignored by collect, record and the normal test run. A scene with an `ai` option and no narration is the opt-in for `pdg narrate` (coming in AI-4); scenes without `ai` are never filled in automatically.

## pdg observe

```
node bin/pdg.js observe <demo>
```

Runs the test fast (no video, no `slowMo`) and writes, in `.build/<demo>/`:

- `observe/NN-<scene>.jpg`: screenshot of the viewport when scene `<scene>` starts (the last one, `end`, when the test ends), downscaled to `ai.observe.imageWidth` pixels;
- `observe/NN-<scene>.txt`: what is visible in the viewport as text, in reading order, one row per line with table cells joined by ` | `, plus the state of form fields (`[Search Pages: tool]`, `[x] Compare previous`, `[Group by: Week]`); iframes follow after a `--- frame <url> ---` line. This is what the AI steps read;
- `observe/NN-<scene>.full.txt`: the full text of the page and of every iframe (`innerText`), including closed menus and everything below the viewport;
- `observe/NN-<scene>.aria.txt`: accessibility snapshot of the page including iframes (long, for later use);
- `observe.json`: the list of states and scenes. A scene's `before` is the state when it starts and its `after` the state when the next scene starts, so the AI sees what the scene changed;
- `narration.json`: the same file `collect` writes.

A capture that fails (for example a closed page) does not fail the run: the problem is stored in the state's `error`.

## Models

`ai.narration` writes the text, `ai.vision` reads screenshots, `ai.implementer` is reserved for later steps. All three have the same settings (`baseURL`, `model`, `apiKey`, `temperature`, `maxTokens`, `timeoutMs`, `retries`, `jsonMode`, `extra`). They can point to the same server.

```
node bin/pdg.js llm-check                                    # narration model
node bin/pdg.js llm-check --role vision --image .build/<demo>/observe/00-<scene>.jpg
```

A model that thinks before answering needs `extra: { chat_template_kwargs: { enable_thinking: false } }` (check with `llm-check`). Images are sent as base64 data URLs; keep `ai.observe.imageWidth` small, because every image costs tokens.

## Seeing what the model is told

```node bin/pdg.js brief <demo> [--scene <id>] [--level steps|hint|text|facts|images]
```

Prints the exact messages for each scene (system rules, two generic examples, the scene information) and an estimate of the tokens. No model is called. Needs `pdg observe <demo>` first.

Levels of evidence: `steps` (title, description, previous narration, the steps), `hint` (plus background and the scene's `ai` hint, notes, instructions), `text` (plus the page text at the end of the scene and the lines that were added or removed), `facts` (plus facts from the vision model's look at the before and after screenshots), `images` (plus both screenshots attached to the writer's message).

## Measuring quality

```node bin/pdg.js eval narration --demo gsc-demo --levels steps,hint,text --runs 3
node bin/pdg.js eval narration --fixture notes-app
node bin/pdg.js eval narration --demo gsc-demo --levels facts,images --role vision   # needs a vision-capable model
```

For every scene, run and level the model writes a narration; the tool checks it mechanically and prints one row per level:

| Column | Meaning |
|---|---|
| ok | a valid narration was produced within the retries |
| first-try | valid on the first attempt |
| soft | valid, but with a soft warning (not about the scene, invented number, repeats the previous narration) |
| overlap | word overlap with your own narration of the scene (0 to 1; a rough indicator only) |
| verdict | GOOD (ok 95% and first-try 60%), USABLE (ok 80%), INADEQUATE |

The report `.build/eval/narration-<name>-<time>.md` lists every generated narration next to yours. The numbers say whether the output is usable; your reading decides whether it is good.

Hard rules (the model is asked again): length limits, one paragraph, plain text, no emoji, no quotation marks around it, no placeholders, no selectors or code talk. Settings: `ai.style`, `ai.minChars`, `ai.maxChars`, `ai.brief.*`.

