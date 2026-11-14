# prd-demo-gen — AI-7-fixes-1

**Why:** `pdg author-probe` failed with `Cannot find module '.../src/author/browser.js' imported from '.../src/stages/author-probe.ts'`. The stage loads the browser module only when it is needed (so that the other commands do not load Playwright), and it did that with a dynamic `await import('../author/browser')`. `bin/pdg.js` runs the TypeScript sources through the `tsx` CommonJS hook only (`require('tsx/cjs')`), and that hook does not resolve a dynamic `import()`: Node then looks for a `.js` file. My tests inject a fake page, so they never reached that line. I reproduced it here: with only the `tsx/cjs` hook `require('./b')` loads a `.ts` module and `import('./b')` fails with the same message. The fix is to use `require`, which the hook handles (and it keeps the module lazy).

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

---

## Prompt 1: src/stages/author-probe.ts

**Context:** One edit: the default page opener is loaded with `require`.
**Target File:** `src/stages/author-probe.ts` (edit)

**Change 1:**
Identifier: the line `    opts.openPage ?? (await import('../author/browser')).openPlaywrightPage;` (the line after `  const open =`)
Instruction: replace that one line with these two lines.
```ts
    opts.openPage ??
    (require('../author/browser') as typeof import('../author/browser')).openPlaywrightPage;
```

**Verify:**
```
npx tsc --noEmit
node -e "require('tsx/cjs'); const m=require('./src/author/browser'); console.log(typeof m.openPlaywrightPage)"
grep -rn "await import(" src
npx vitest run tests/author-probe.test.ts
```
Expected: `tsc` no output; `function`; the `grep` prints nothing (no other dynamic import in `src`; if it prints a line, STOP and paste it); `8 passed`.

---

## Review gate (human)

Run the command that failed again:
```
time node bin/pdg.js author-probe http://localhost:8000/tools/gsc-insight/app/index.html --goal "filter the pages by the word tool" --demo gsc-demo
```
Paste the output. If the browser does not start, the message should name the reason (for example a missing Chromium: `npx playwright install chromium`).
