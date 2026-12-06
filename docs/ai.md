# AI input and observe

## What the AI steps will use

| Level | Where it lives |
|---|---|
| The product | `ai.title`, `ai.description`, `ai.context`, `ai.style` in `pdg.config.json` |
| One demo | the same settings in `demos/<name>/demo.config.json` |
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

## Tool calling (for the chat of phase 2)

The chat lets the model act through tools (`src/ai/chat-tools.ts`: list and show scenes, set or rewrite a narration, set or write a caption, set a pause, record a scene again, add or remove a scene, render). Before the chat is built on them, measure whether your model calls them correctly:

```
node bin/pdg.js llm-check --tools --thinking off          # ten typical requests, one run
node bin/pdg.js llm-check --tools --thinking on --runs 3  # the same with thinking, three runs each
node bin/pdg.js llm-check --tools --case reauthor,add     # only some requests
```

Each request ("Make the intro narration shorter and friendlier.", "Redo the date filter scene, it has to end with September 1 to September 30 selected.", ...) is sent with all tools and a short scene list; the answer passes when the first tool call is the right tool with the right arguments. Every failure is listed with what went wrong: `wrong-tool`, `wrong-args` (with the arguments that were off), `no-tool` (the model answered in words), `text-tool-call` (the model wrote the call as text instead of a tool call) or `error`. The details are in `.build/tool-check-<role>-<thinking>.json`.

- llama.cpp needs `--jinja` on `llama-server` for tool calls; without it the answers end up as `text-tool-call` or `no-tool`.
- `--thinking on|off` sets `chat_template_kwargs.enable_thinking` for this check only (with thinking: at least 8192 tokens and ten minutes per request); `config` (the default) uses your settings as they are.
- The requests and the expected calls are in `src/stages/tool-check.ts`.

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

Hard rules (the model is asked again): length limits, one paragraph, plain text, no emoji, no quotation marks around it, no placeholders, no selectors or code talk. Settings: `ai.style`, `ai.minChars`, `ai.maxChars`, `ai.brief.*`

## Tuning prompts and styles (no code changes)

Everything the model is told is a setting, in `pdg.config.json` or in `demos/<name>/demo.config.json`. `docs/config-reference.md` lists all of them with their defaults; `node bin/pdg.js config-show ai --demo <name>` prints the values a demo really uses.

```json
{
  "ai": {
    "title": "GSC Insight",
    "description": "A browser tool that analyses Google Search Console exports.",
    "style": "caption",
    "styles": {
      "mine": { "text": "Calm, second person, two sentences.", "maxChars": 260 }
    },
    "level": "text",
    "prompt": {
      "system": ["You write ...", "- Style: {{style}}", "{{examplesNote}}", "Answer with a JSON object: {\"narration\": \"<text>\"}"],
      "examples": []
    }
  }
}
```

- `style`: a name from `ai.styles`, or the style text itself.
- `styles`: your own styles, each a text or `{ "text", "minChars", "maxChars" }`.
- `level`: the evidence used by `pdg narrate`.
- `examples`: optional, each `{ "user": "the scene message", "narration": "the answer" }`.

- `ai.prompt.system` placeholders: `{{style}}`, `{{minChars}}`, `{{maxChars}}`, `{{examplesNote}}`.
- `ai.prompt.user` placeholders: `{{product}}`, `{{background}}`, `{{previous}}`, `{{scene}}`, `{{goal}}`, `{{notes}}`, `{{instructions}}`, `{{steps}}`, `{{pageText}}`, `{{changes}}`, `{{facts}}`, `{{imagesNote}}`, `{{sceneId}}`, `{{position}}`. A line that holds only a placeholder disappears when that block is empty at the chosen level. An unknown placeholder is an error that lists the valid ones.
- Examples are empty by default because small models are easily confused by them; add them only when you need them.
- Styles you define are added to the shipped ones (`concise`, `caption`, `explainer`, `tutorial`). A one-word `ai.style` that is not a known style is reported as a warning.

The loop: edit the config, run `pdg brief <demo> --scene <id>` to see the exact messages, run `pdg narrate <demo> --samples 3` to compare alternatives without writing anything, then run `pdg narrate <demo>`.

## pdg narrate

```bash
node bin/pdg.js narrate <demo>                       # write narration for scenes with an ai option and no narration
node bin/pdg.js narrate <demo> --dry-run             # print only
node bin/pdg.js narrate <demo> --samples 3           # three alternatives per scene, writes nothing
node bin/pdg.js narrate <demo> --regenerate a,b      # also (re)write these scenes
node bin/pdg.js narrate <demo> --level hint          # evidence level (default: ai.level)
node bin/pdg.js narrate <demo> --regenerate a --instruction "shorter, mention the export button"
node bin/pdg.js narrate <demo> --regenerate a --caption   # write the caption only
```

A scene is filled in when it has an `ai` option and its narration is missing, `null` or starts with `TODO`. The demo is observed first when `observe.json` is missing or older than the spec. Only the narration argument of the marker is replaced (or inserted after the id); caption, `tts`, `padMs`, the `ai` option and all other statements stay untouched. Scenes are processed in order and see the previous narrations. A scene that fails the checks is left unchanged and reported.

More options: `--rewrite` also rewrites scenes that already have a narration, using it as the hint (scenes with an `ai` option keep their hint), so short manual narrations can be upgraded without annotating every scene. `pdg run <demo> --narrate` runs `narrate` first and then the whole pipeline.

`--instruction <text>` (with `--regenerate`) says what to change. Only the scenes in `--regenerate` are written; the model gets the instruction and the current narration as extra instructions, after the scene's own `ai.instructions`. It needs a level above `steps`, because the prompt has no extra instructions at that level.

`--caption` (with `--regenerate`) writes a short on-screen caption into the marker's `caption` option instead of the narration, so the text on screen can differ from the audio. The narration, `tts` and the audio stay as they are. The caption uses the `caption` style (`ai.styles.caption`, or the built-in "One short sentence of at most 12 words ..."), at least 10 and at most `captions.maxCharsPerLine` x `captions.maxLines` characters (84 by default), and the model gets the spoken narration. `--instruction` can be added.

## pdg propose

```
node bin/pdg.js propose <demo> --dry-run   # show the proposal, write nothing
node bin/pdg.js propose <demo>             # write .build/<demo>/proposal.json
node bin/pdg.js propose <demo> --apply     # also insert the markers into the spec
node bin/pdg.js apply <demo> .build/<demo>/proposal.json   # insert them later (refused if the spec changed)
```

The model reads the statement outline (like `pdg outline`), the product description (`ai.title`, `ai.description`) and the scenes that already exist, and proposes where scenes start, an id and a one-sentence hint for each. The markers are inserted as `await demo.scene('id', null, { ai: 'hint' })`; `pdg narrate <demo>` then writes the narrations from the hints. Settings: `ai.prompt.proposeSystem`, `ai.prompt.propose` (one line per element, `{{placeholders}}`), `ai.propose.role` (`narration` or `implementer`), `ai.propose.maxScenes`, `ai.propose.minStatements`.

A small model cannot be trusted with numbers, so the tool repairs the answer and prints a `note:` for every repair: steps that do not exist are dropped, the first scene starts at the first step after the page opening, a scene at an existing marker or at the same step as another is dropped, a scene with fewer than `minStatements` steps is merged into its neighbour (its start is dropped; a first scene absorbs the next one instead), ids are made kebab-case and unique, and an empty hint is replaced by the summary of the first step. The model is asked again only when nothing usable is left, and the question names the starts it gave and the valid range; when the spec already has scenes, "no new scenes were proposed" is a valid result and nothing is written. `ai.propose.minStatements` is the main knob for how finely the demo is split: a higher value gives fewer, longer scenes (default 2). Review the result with `git diff` after `--apply`.

## pdg author

```
node bin/pdg.js author <demo> --url <url> --goal "set the date range to September 2026" --goal "filter the pages by the word tool"
node bin/pdg.js author <demo> --goals-file goals.txt --narrate
```

The model operates the page for each goal (the same engine as `pdg author-probe`, see below), the goals run one after the other in one browser session, and every goal becomes a scene: `await demo.scene('<id>', null, { ai: '<the goal>' });` followed by the statements that had an effect. The recording is written to `.build/<demo>/codegen.ts` and stitched into the spec like `pdg codegen` does (a missing demo is created as a bare demo and needs `--url`; for a spec that already has statements give `--append`, `--after <scene>` or `--replace <scene>`, or the terminal asks; `--dry-run` records without changing the spec; the old spec is saved to `.build/<demo>/spec.before-stitch.ts`). The first goal that is not reached stops the run (the page is then in an unknown state); what it did before is kept, with a comment `// goal not reached (...)` in the recorded file. Steps that changed nothing are left out of the spec and shown as comments in the recorded file. The goals are the hints of the scenes, so `pdg narrate <demo>` (or `--narrate`) writes the narrations next. Details are in `.build/<demo>/author.json`. The model decides when a goal is done: say in the goal what the end state is (for example "from September 1 to September 30"), and look at the result before you make the video.

### Changing one scene in place

```
node bin/pdg.js author <demo> --replace <scene> --goal "pick September 2026 in the date menu"
node bin/pdg.js author <demo> --after <scene> --goal "open the export menu"
```

With `--append`, `--after <scene>` or `--replace <scene>` the browser is first brought to that point: the spec statements before it are run in the new browser (the first `page.goto` is left out, because the browser already opens the start URL; `demo.scene`, `demo.wait` and `demo.end` do nothing there). `--replace` runs up to the scene's marker, `--after` up to the end of the scene, `--append` up to `demo.end()`. Then the goals run from there. The output says how many statements were replayed. `--fresh` skips the replay and starts from the URL, as before.

`--replace <scene>` takes exactly one goal. The scene keeps its marker, id, narration and caption; its statements are replaced by the new ones and its `ai` hint becomes the goal. Rewrite the narration afterwards with `pdg narrate <demo> --regenerate <scene>`.

The replay runs the statements as plain JavaScript in one function, with `page`, `expect` and `demo` defined (TypeScript types are taken out on Node 22.13 or newer). A statement that uses a variable defined outside the test (for example a URL built at the top of the file) cannot run there; the error says "could not bring the browser to ..." and names the failure. Use `--fresh` then, or move the value into the test.

## pdg author-probe (experiment)

```
node bin/pdg.js author-probe <url> --goal "filter the pages by the word tool" --demo <demo>             # one decision, nothing is touched
node bin/pdg.js author-probe <url> --goal "..." --demo <demo> --execute --steps 8 --headed              # performs the steps
```

The model sees a list of element names with their role (`button "Apply"`, `textbox "Search Pages..." = "tool"`), taken from the AI snapshot of the page: all named elements of the page, the ones that share words with the goal first, at most `ai.author.maxElements`. It answers the next 1 to 4 steps in words (`{"action": "fill", "target": "Search Pages", "value": "tool"}`), never a number or a reference; the tool finds the element for each target on the current page (exact name first, then names that contain the target or share words, only elements the action fits) and turns the step into a Playwright statement. Without `--execute` it stops after the first answer. With `--execute` it runs the steps of an answer in order with a fresh snapshot after each, and asks again when a step cannot be resolved, is blocked, repeats or fails, until `done`, the step limit, the page leaving the site, or three such problems in a row. An action on an element whose name contains a word of `ai.author.blockWords` (delete, pay, sign out, ...) is not performed unless the goal contains that word; an action done twice in the last four steps is refused. `--vision screenshot` attaches a screenshot of the viewport (`.build/author-probe/ask-NN.jpg`). After opening the page and after each action the tool waits `ai.author.settleMs`, then until the page stops changing. Logins are not typed: use `--load-storage`. Results are printed and saved to `.build/author-probe.json` (with the first 60 lines of the raw snapshot). Settings: `ai.prompt.authorSystem`, `ai.prompt.author`, `ai.author.role`, `maxElements`, `settleMs`, `maxSteps`, `blockWords`, `vision`, `imageQuality`. Only controls are offered (buttons, links, text fields, checkboxes, selects, tabs, ...; cells only when the page marks them clickable). A field without a name is listed by its placeholder (`textbox "Search Pages..."`, written as `getByPlaceholder`), and a field with neither as `combobox 1`, `textbox 2` (written with the role and `.nth`); a target copied with its role word (`checkbox "Compare previous"`) is understood. After each step the history lists the new elements that appeared, so that the model can use a menu it just opened. The options of a native select are read from the page and shown (`combobox "combobox 1" = "August" [options: August | September | ...]`), and a `select` value has to be one of them (an exact name in any case or a unique prefix is accepted and written exactly). `fill` on a list, and a click on a text field (use `fill`, it focuses the field by itself), are refused and explained to the model. `--codegen --demo <name>` also writes the statements that worked as `.build/<demo>/codegen.ts`; `pdg stitch <demo>` inserts them into the spec. The tool does not scroll by itself; Playwright scrolls an element into view when it acts on it.


## Troubleshooting

- `node bin/pdg.js config-show ai.narration --demo <demo>` prints the settings the AI steps really use (the global config merged with the demo config, API keys masked). Check `extra` and `maxTokens` there.
- "the model probably spent its tokens thinking": the model thinks before it answers and the answer limit ran out. Set `ai.narration.extra` to `{ chat_template_kwargs: { enable_thinking: false } }` and keep `ai.narration.maxTokens` large (for example 2048). `maxTokens` is the limit of the model's answer in tokens; `ai.maxChars` is only the longest allowed narration in characters and should stay small (a few hundred).
- A warning that names `ai.title` and `ai.description`: the model does not know what the product is; set them. Every generation is appended to `.build/<demo>/ai-history.jsonl`. Review the result with `git diff`, then run `pdg run <demo>`.
- `LLM request ... failed: connect ECONNREFUSED ...`: nothing listens on that address and port (check `baseURL` and that the model server runs). `ECONNRESET`: the server closed the connection, look at its log. `ENOTFOUND`: wrong host name. `timed out after N s`: the model needed longer than `timeoutMs` of that role; a thinking model on a CPU needs several minutes, so set `timeoutMs` (for example 600000) together with `maxTokens`.

## Seeing what the model thinks

```
node bin/pdg.js narrate <demo> --regenerate <scene> --thinking --dry-run   # thinking ON for this run (slow), prints the reasoning
node bin/pdg.js narrate <demo> --show-reasoning --dry-run                  # prints the reasoning when your settings let the model think
node bin/pdg.js brief <demo> --scene <scene>                               # the exact messages the model gets
```

`--thinking [tokens]` switches thinking on for one run (answer limit 8192 tokens unless you give a number, timeout at least ten minutes) and prints the reasoning: it shows how the model understood the scene, which is usually the fastest way to find what is missing or misleading in the prompt. On a CPU it takes minutes for one scene, so use it on one scene. The reasoning is also saved in `.build/<demo>/ai-history.jsonl`, and `pdg llm-check` prints the start of it. When an answer fails, the error shows the end of the reasoning.

The tool rejects (and asks the model again about) narrations that are too long or too short, are not one plain paragraph, do not end with `.`, `!` or `?`, mix English with characters of another script, or mention selectors and code. The limit sent to the server is twice `maxChars`, so text is never cut in the middle of a sentence.

A narration that is too long is not always rejected: when it starts with whole sentences that fit `maxChars`, it is cut after the last whole sentence that fits and a `soft:` note says so (a small model cannot count characters, so asking again rarely helps). If not even the first sentence fits, or what is left is shorter than `minChars`, the model is asked again. The code rule flags `css selector`, `locator`, `nth-child`, `div`, `.class-names` and the characters `{ } < > => ::`; the plain word "selector" is allowed. A style can carry its own limits, for example `styles: { walkthrough: { text: '...', maxChars: 300 } }`.

