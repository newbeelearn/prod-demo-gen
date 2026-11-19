# prd-demo-gen — AI-12-fixes-1

**What your two runs showed**
- **Run 2 worked end to end:** `pdg author gsc-new-2 ...` created the bare demo, ran the three goals in one session (72 s, 6 s and 20 s), reached all three (`done`), and stitched 15 statements into the spec. This is the first time URL and goals have produced a spec by themselves.
- **Run 1 failed with `demos/gsc-new already exists`:** you had deleted only the spec file, the demo folder (with its `demo.config.ts`) was still there, and the creation of a bare demo refuses a folder that exists. It is now tolerant: if the folder exists but the spec does not, only the spec is created (and `demo.config.ts` only if it is missing; an existing one is never touched). A demo that has a spec is still refused ("already exists"). This also applies to `pdg codegen`, which uses the same function.
- **The line `next: pdg propose gsc-new-2 (scenes), then pdg narrate` was wrong for `author`:** the scenes already exist (one per goal, the goal is the hint). The output now says `next: pdg narrate <demo> (writes the narrations from the goals), then pdg run <demo>`.

## Rules for the implementing model (read before every prompt)

1. Do exactly what the prompt says. Create or edit only the Target File.
2. Copy content exactly. Do not rename, reformat or "improve".
3. Do not change any other file. Do not install any package.
4. Run the Verify commands. If the output differs from "Expected", STOP and paste the full output.
5. Project facts: Linux, Node 24, npm, CommonJS, TypeScript run through `tsx`, tests with Vitest, zod 4.

Prompts must be run in order.

---

## Prompt 1: src/scaffold.ts

**Context:** `scaffoldBareDemo` creates only what is missing: the spec (refused when it exists) and `demo.config.ts` (only when it does not exist). One edit.
**Target File:** `src/scaffold.ts` (edit)

**Change 1:**
Identifier: the whole function `export function scaffoldBareDemo(name: string, url: string, root: string = process.cwd()): string[] { ... }` (from its first line to its closing `}`)
Instruction: replace the whole function with exactly this.
```ts
export function scaffoldBareDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  if (fs.existsSync(spec)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const created: string[] = [];
  fs.writeFileSync(spec, bareSpecTemplate(name, url));
  created.push(spec);
  if (!fs.existsSync(config)) {
    fs.writeFileSync(config, renderConfigTemplate('demo'));
    created.push(config);
  }
  return created;
}
```

**Verify:** `npx tsc --noEmit` → no output, exit 0; `npx vitest run tests/scaffold-bare.test.ts tests/codegen.test.ts` → all pass.

---

## Prompt 2: src/stages/author.ts

**Context:** `formatAuthor` leaves out the `next:` line of the stitch result (it suggests `pdg propose`) and gives its own. One edit.
**Target File:** `src/stages/author.ts` (edit)

**Change 1:**
Identifier: the line `    lines.push(formatStitch(result.stitched));`
Instruction: replace it with these lines.
```ts
    lines.push(...formatStitch(result.stitched).split('\n').filter((line) => !line.startsWith('next:')));
    if (!result.stitched.dryRun && !result.stitched.cancelled) {
      lines.push(`next: pdg narrate ${result.demo} (writes the narrations from the goals), then pdg run ${result.demo}`);
    }
```

**Verify:** `npx tsc --noEmit` → no output, exit 0.

---

## Prompt 3: tests/scaffold-bare.test.ts

**Context:** One more test: a demo folder whose spec was deleted. This replaces the whole file.
**Target File:** `tests/scaffold-bare.test.ts` (replace whole file)

**Change 1:**
Identifier: whole file
Instruction: replace the entire content with exactly this.
```ts
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseSpec } from '../src/ast/source';
import { bareSpecTemplate, scaffoldBareDemo } from '../src/scaffold';

describe('bare demo', () => {
  it('the template is a valid spec without placeholder scenes', () => {
    const text = bareSpecTemplate('my-demo', 'http://x/');
    expect(text).not.toContain('TODO');
    expect(text).toContain('await page.goto("http://x/");');
    expect(parseSpec(text, 'bare.ts').statements).toHaveLength(2);
  });

  it('scaffoldBareDemo creates the spec and the demo config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const files = scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(files.map((f) => path.basename(f))).toEqual(['my-demo.spec.ts', 'demo.config.ts']);
    for (const file of files) expect(fs.existsSync(file)).toBe(true);
  });

  it('refuses an existing demo and an invalid name', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    scaffoldBareDemo('my-demo', 'http://x/', root);
    expect(() => scaffoldBareDemo('my-demo', 'http://x/', root)).toThrow(/already exists/);
    expect(() => scaffoldBareDemo('My_Demo', 'http://x/', root)).toThrow(/invalid demo name/);
  });

  it('fills in a demo folder whose spec was deleted and keeps its config', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-bare-'));
    const [spec, config] = scaffoldBareDemo('my-demo', 'http://x/', root);
    fs.unlinkSync(spec);
    fs.writeFileSync(config, '// my own settings\n');
    const created = scaffoldBareDemo('my-demo', 'http://y/', root);
    expect(created).toEqual([spec]);
    expect(fs.readFileSync(config, 'utf8')).toBe('// my own settings\n');
    expect(fs.readFileSync(spec, 'utf8')).toContain('await page.goto("http://y/");');
  });
});
```

**Verify:** `npx vitest run tests/scaffold-bare.test.ts` → `4 passed`.

---

## Prompt 4: tests/author.test.ts

**Context:** Two edits: the wording test also checks the new `next:` line, and a new test for a demo folder without a spec.
**Target File:** `tests/author.test.ts` (edit)

**Change 1:**
Identifier: the line `    expect(text).toContain('details: ');`
Instruction: add these two lines directly after it.
```ts
    expect(text).toContain('next: pdg narrate demo-a (writes the narrations from the goals), then pdg run demo-a');
    expect(text).not.toContain('pdg propose');
```

**Change 2:**
Identifier: the line `  it('--dry-run records the file but does not change the spec', async () => {`
Instruction: insert this block directly BEFORE that line (leave a blank line between the blocks).
```ts
  it('creates the spec of a demo folder whose spec file was deleted', async () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.ts'), '// mine\n');
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(new FakePage([S0, S1]), client) });
    expect(result.created).toBe(true);
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.ts'), 'utf8')).toBe('// mine\n');
  });

```

**Verify:** `npx vitest run tests/author.test.ts` → `11 passed`; `npm run check` → all pass (102 test files, 573 tests: 571 + 2).

---

## Review gate (human)

1. Delete the spec of the demo again and run the same command as in your first run; it must now say `created demos/gsc-new/ (bare spec)` and keep your `demos/gsc-new/demo.config.ts`.
2. Open `demos/gsc-new-2/gsc-new-2.spec.ts` (the demo from your second run) and send it to me: I want to see the three scenes with their hints and the statements, next to your recorded `gsc-demo`.
3. Then the rest of the chain on that demo: `node bin/pdg.js narrate gsc-new-2 --samples 2 --dry-run`, `node bin/pdg.js narrate gsc-new-2`, `node bin/pdg.js run gsc-new-2 --draft`, and tell me how the draft video compares with the manual one (timing of the clicks, whether every step shows what the narration says, anything that has to be fixed by hand).
