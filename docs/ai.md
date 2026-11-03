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
- `observe/NN-<scene>.txt`: the text of the page and of every iframe (`innerText`);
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
