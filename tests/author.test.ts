import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { ProbePage } from '../src/author/page';
import type { ActionChoice } from '../src/author/statement';
import { buildDir } from '../src/io';
import { specFile } from '../src/project';
import { bareSpecTemplate } from '../src/scaffold';
import { resolveConfig } from '../src/schemas/index';
import { authorDemo, formatAuthor, readGoals, sceneIdFor } from '../src/stages/author';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 10, promptTokens: 100 };
  }
}

class FakePage implements ProbePage {
  acts: ActionChoice[] = [];
  ran: string[] = [];
  closed = false;
  private index = 0;
  constructor(private snapshots: string[]) {}
  url(): string {
    return 'http://app.test/';
  }
  async title(): Promise<string> {
    return 'App';
  }
  viewport(): { width: number; height: number } {
    return { width: 1280, height: 800 };
  }
  async snapshot(): Promise<string> {
    return this.snapshots[Math.min(this.index, this.snapshots.length - 1)];
  }
  async screenshot(): Promise<string> {
    return 'data:image/jpeg;base64,AAAA';
  }
  async options(): Promise<{ labels: string[] | null; info: string }> {
    return { labels: null, info: 'unknown' };
  }
  async act(choice: ActionChoice): Promise<void> {
    this.acts.push(choice);
    this.index++;
  }
  async settle(): Promise<void> {}
  async run(code: string): Promise<void> {
    this.ran.push(code);
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

const S0 = ['- button "Last 30 Days" [ref=e1] [cursor=pointer]', '- textbox "Search Pages..." [ref=e2]'].join('\n');
const S1 = `${S0}\n- button "Apply" [ref=e3] [cursor=pointer]`;
const S2 = `${S1}\n- text: filtered`;

const config = resolveConfig({ ai: { title: 'GSC', description: 'Explore search data', author: { settleMs: 0 } } });
const step = (action: string, target: string, value = '') => ({ action, target, value });
const answer = (steps: unknown[], done = false) => ({ done, steps });
const DONE = answer([], true);
const GOAL1 = 'open the date menu';
const GOAL2 = 'filter the pages by the word tool';

function makeRoot(spec?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-author-'));
  if (spec !== undefined) {
    const dir = path.join(root, 'demos', 'demo-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'demo-a.spec.ts'), spec);
  }
  return root;
}

const specOf = (root: string): string => fs.readFileSync(specFile('demo-a', root), 'utf8');
const base = (page: FakePage, client: LlmClient, extra: Record<string, unknown> = {}) => ({
  config,
  client,
  openPage: async () => page,
  ...extra,
});

describe('authorDemo', () => {
  it('runs the goals one after the other on one page, writes one scene per goal and stitches them into a new bare demo', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1, S2]);
    const client = new ScriptedClient([
      answer([step('click', 'Last 30 Days')]),
      DONE,
      answer([step('fill', 'Search Pages', 'tool')]),
      DONE,
    ]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1, GOAL2], ...base(page, client) });
    expect(result.created).toBe(true);
    expect(result.goals.map((g) => [g.id, g.stopped, g.statements])).toEqual([
      ['open-the-date-menu', 'done', 1],
      ['filter-the-pages-by-the-word', 'done', 1],
    ]);
    expect(page.closed).toBe(true);
    const spec = specOf(root).split('\n');
    const lines = [
      "  await demo.scene('open-the-date-menu', null, { ai: 'open the date menu' });",
      "  await page.getByRole('button', { name: 'Last 30 Days' }).click();",
      "  await demo.scene('filter-the-pages-by-the-word', null, { ai: 'filter the pages by the word tool' });",
      "  await page.getByRole('textbox', { name: 'Search Pages...' }).fill('tool');",
      '  await demo.end();',
    ];
    const positions = lines.map((l) => spec.indexOf(l));
    expect(positions.every((p) => p > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(specOf(root).match(/page\.goto/g)).toHaveLength(1);
    expect(fs.existsSync(path.join(buildDir('demo-a', root), 'author.json'))).toBe(true);
    expect(result.stitched).toMatchObject({ inserted: 4, cancelled: false });
  });

  it('keeps steps without a visible effect out of the spec, but shows them in the recorded file', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days'), step('click', 'Apply')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(page, client) });
    const recorded = fs.readFileSync(result.recordedFile as string, 'utf8');
    expect(recorded).toContain("  // no visible effect, left out: await page.getByRole('button', { name: 'Apply' }).click();");
    expect(specOf(root)).not.toContain("name: 'Apply'");
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
  });

  it('stops at the first goal that is not reached, does not run the later goals and says so', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1]);
    const bad = answer([step('click', 'Nothing here')]);
    const client = new ScriptedClient([bad, bad, bad]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1, GOAL2], ...base(page, client) });
    expect(result.goals).toHaveLength(1);
    expect(result.goals[0].stopped).toBe('the model gave no valid answer');
    expect(result.notRun).toEqual([GOAL2]);
    expect(result.stitched).toBeNull();
    expect(specOf(root)).toBe(bareSpecTemplate('demo-a', 'http://app.test/'));
    const text = formatAuthor(result);
    expect(text).toContain('NOT reached (the model gave no valid answer)');
    expect(text).toContain(`not run (an earlier goal was not reached): "${GOAL2}"`);
    expect(text).toContain('no statements were recorded; the spec was not changed');
  });

  it('keeps what a goal did before it failed, with a comment in the recorded file', async () => {
    const root = makeRoot();
    const page = new FakePage([S0, S1]);
    const bad = answer([step('click', 'Nothing here')]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), bad, bad, bad]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1, GOAL2], ...base(page, client) });
    expect(result.goals[0]).toMatchObject({ stopped: 'the model gave no valid answer', statements: 1 });
    expect(fs.readFileSync(result.recordedFile as string, 'utf8')).toContain(
      '// goal not reached (the model gave no valid answer): open the date menu',
    );
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
    expect(formatAuthor(result)).toContain('goal 1 "open the date menu" -> scene open-the-date-menu: NOT reached');
  });

  it('into a spec that already has statements it needs a flag or a terminal, and scene ids stay unique', async () => {
    const existing = [
      "import { test, expect } from '../../src/demo-fixture';",
      '',
      "test('t', async ({ page, demo }) => {",
      '  await page.goto("http://app.test/");',
      "  await demo.scene('open-the-date-menu', 'Old.');",
      "  await page.getByRole('button', { name: 'Old' }).click();",
      '  await demo.end();',
      '});',
      '',
    ].join('\n');
    const root = makeRoot(existing);
    const client1 = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    await expect(
      authorDemo('demo-a', { root, goals: [GOAL1], interactive: false, ...base(new FakePage([S0, S1]), client1) }),
    ).rejects.toThrow('--append, --after <scene> or --replace <scene>');
    expect(specOf(root)).toBe(existing);

    const client2 = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', {
      root,
      goals: [GOAL1],
      mode: { kind: 'append' },
      ...base(new FakePage([S0, S1]), client2),
    });
    expect(result.created).toBe(false);
    expect(result.goals[0].id).toBe('open-the-date-menu-2');
    expect(specOf(root)).toContain("  await demo.scene('open-the-date-menu-2', null, { ai: 'open the date menu' });");
  });

  it('creates the spec of a demo folder whose spec file was deleted', async () => {
    const root = makeRoot();
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.json'), '{ "padMs": 500 }\n');
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(new FakePage([S0, S1]), client) });
    expect(result.created).toBe(true);
    expect(specOf(root)).toContain("name: 'Last 30 Days'");
    expect(fs.readFileSync(path.join(root, 'demos', 'demo-a', 'demo.config.json'), 'utf8')).toBe('{ "padMs": 500 }\n');
  });

  it('--dry-run records the file but does not change the spec', async () => {
    const root = makeRoot();
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], dryRun: true, ...base(new FakePage([S0, S1]), client) });
    expect(result.stitched?.dryRun).toBe(true);
    expect(fs.existsSync(result.recordedFile as string)).toBe(true);
    expect(specOf(root)).toBe(bareSpecTemplate('demo-a', 'http://app.test/'));
  });

  it('needs a goal, and a start URL for a demo that does not exist; the browser is not opened before', async () => {
    let opened = 0;
    const openPage = async () => {
      opened++;
      return new FakePage([S0]);
    };
    await expect(authorDemo('demo-a', { root: makeRoot(), url: 'http://app.test/', goals: [], config, openPage })).rejects.toThrow(
      'give at least one goal',
    );
    await expect(authorDemo('demo-a', { root: makeRoot(), goals: [GOAL1], config, openPage })).rejects.toThrow('--url');
    expect(opened).toBe(0);
  });
});

describe('sceneIdFor', () => {
  it('makes a kebab-case id from the first words, unique, with a fallback', () => {
    const used = new Set<string>();
    expect(sceneIdFor('Set the date range to September 2026 and turn on compare previous', used, 1)).toBe('set-the-date-range-to-september');
    expect(sceneIdFor('Set the date range to September 2026', used, 2)).toBe('set-the-date-range-to-september-2');
    expect(sceneIdFor('???', used, 3)).toBe('scene-3');
    expect(sceneIdFor('a'.repeat(60), used, 4)).toBe('a'.repeat(40));
  });
});

describe('formatAuthor', () => {
  it('words the goals and the stitch result', async () => {
    const root = makeRoot();
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, url: 'http://app.test/', goals: [GOAL1], ...base(new FakePage([S0, S1]), client) });
    const text = formatAuthor(result);
    expect(text).toContain('created demos/demo-a/ (bare spec)');
    expect(text).toContain('goal 1 "open the date menu" -> scene open-the-date-menu: done, 2 questions, 1 statement');
    expect(text).toContain('inserted 2 statements before demo.end()');
    expect(text).toContain('details: ');
    expect(text).toContain('next: pdg narrate demo-a (writes the narrations from the goals), then pdg run demo-a');
    expect(text).not.toContain('pdg propose');
  });
});

describe('readGoals', () => {
  it('reads one goal per line and ignores empty lines and comments', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-goals-')), 'goals.txt');
    fs.writeFileSync(file, '# the tour\nopen the date menu\n\n  filter the pages by the word tool  \r\n# last\n');
    expect(readGoals(file)).toEqual(['open the date menu', 'filter the pages by the word tool']);
  });
});

describe('authorDemo in place', () => {
  const EXISTING = [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    "test('t', async ({ page, demo }) => {",
    '  await page.goto("http://app.test/");',
    "  await demo.scene('open', 'We open it.');",
    "  await page.getByRole('button', { name: 'Open' }).click();",
    "  await demo.scene('dates', 'We pick a date.', { ai: 'old goal' });",
    "  await page.getByRole('button', { name: 'Old' }).click();",
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
  const OPEN = "await page.getByRole('button', { name: 'Open' }).click();";

  it('--replace replays the spec to the start of the scene, keeps its marker and narration and sets the goal as its ai hint', async () => {
    const root = makeRoot(EXISTING);
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'replace', scene: 'dates' }, ...base(page, client) });
    expect(page.ran).toEqual([`await demo.scene('open', 'We open it.');\n${OPEN}`]);
    expect(result.replayed).toBe(2);
    const spec = specOf(root);
    expect(spec).toContain("  await demo.scene('dates', 'We pick a date.', { ai: 'open the date menu' });");
    expect(spec).toContain("  await page.getByRole('button', { name: 'Last 30 Days' }).click();");
    expect(spec).not.toContain("name: 'Old'");
    expect(spec.match(/demo\.scene\(/g)).toHaveLength(2);
    expect(formatAuthor(result)).toContain('replayed 2 spec statements before the first goal');
  });

  it('--replace takes exactly one goal and the browser is not opened otherwise', async () => {
    const root = makeRoot(EXISTING);
    let opened = false;
    const page = new FakePage([S0]);
    await expect(
      authorDemo('demo-a', {
        root,
        goals: [GOAL1, GOAL2],
        mode: { kind: 'replace', scene: 'dates' },
        ...base(page, new ScriptedClient([])),
        openPage: async () => {
          opened = true;
          return page;
        },
      }),
    ).rejects.toThrow('--replace dates takes exactly one goal (given 2)');
    expect(opened).toBe(false);
  });

  it('--after replays to the end of the scene; --fresh starts from the URL', async () => {
    const root = makeRoot(EXISTING);
    const page = new FakePage([S0, S1]);
    const client = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    await authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'after', scene: 'open' }, dryRun: true, ...base(page, client) });
    expect(page.ran).toEqual([`await demo.scene('open', 'We open it.');\n${OPEN}`]);

    const fresh = new FakePage([S0, S1]);
    const client2 = new ScriptedClient([answer([step('click', 'Last 30 Days')]), DONE]);
    const result = await authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'append' }, fresh: true, dryRun: true, ...base(fresh, client2) });
    expect(fresh.ran).toEqual([]);
    expect(result.replayed).toBe(0);
  });

  it('a replay that fails closes the browser, leaves the spec as it is and suggests --fresh', async () => {
    const root = makeRoot(EXISTING);
    const page = new FakePage([S0]);
    page.run = async (): Promise<void> => {
      throw new ReferenceError('pageUrl is not defined');
    };
    await expect(
      authorDemo('demo-a', { root, goals: [GOAL1], mode: { kind: 'append' }, ...base(page, new ScriptedClient([])) }),
    ).rejects.toThrow('could not bring the browser to the end of the demo: pageUrl is not defined');
    expect(page.closed).toBe(true);
    expect(specOf(root)).toBe(EXISTING);
  });
});
