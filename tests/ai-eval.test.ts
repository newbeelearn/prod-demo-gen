import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import type { FactsResult } from '../src/ai/brief';
import {
  formatEvalSummary,
  renderEvalReport,
  runEval,
  summarizeEval,
  verdictFor,
  wordOverlap,
  type EvalRecord,
} from '../src/ai/eval';
import type { EvalScene } from '../src/ai/scenes';
import { resolveConfig } from '../src/schemas/index';

class FnClient implements LlmClient {
  requests: ChatRequest[] = [];
  private fn: (req: ChatRequest, n: number) => string;
  constructor(fn: (req: ChatRequest, n: number) => string) {
    this.fn = fn;
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: this.fn(req, this.requests.length), promptTokens: 10, completionTokens: 7 };
  }
}

const config = resolveConfig({});
const narrationAnswer = (n: number): string =>
  JSON.stringify({ narration: `In part ${n} we apply the filter and watch the table update.` });

const scene = (id: string, over: Partial<EvalScene> = {}): EvalScene => ({
  id,
  steps: [`click button "${id}"`],
  ai: { hint: `Use ${id}` },
  textBefore: 'Table\nOld',
  textAfter: 'Table\nNew',
  images: null,
  reference: null,
  ...over,
});

const record = (over: Partial<EvalRecord>): EvalRecord => ({
  level: 'steps',
  run: 1,
  sceneId: 'a',
  ok: true,
  attempts: 1,
  latencyMs: 1000,
  completionTokens: 30,
  narration: 'text',
  soft: [],
  error: null,
  reference: null,
  overlap: null,
  ...over,
});

describe('runEval', () => {
  it('produces one record per level, run and scene and carries the previous narration forward', async () => {
    const client = new FnClient((_req, n) => narrationAnswer(n));
    const records = await runEval({
      client,
      config,
      scenes: [scene('one'), scene('two')],
      levels: ['steps', 'hint'],
      runs: 2,
    });
    expect(records).toHaveLength(8);
    expect(records.every((r) => r.ok && r.attempts === 1)).toBe(true);
    const secondQuestion = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(secondQuestion.content)).toContain('Previous narration:');
    expect(String(secondQuestion.content)).toContain('In part 1 we apply the filter');
  });

  it('runs the vision stage first at level facts and passes the facts to the writer', async () => {
    const writer = new FnClient((_req, n) => narrationAnswer(n));
    const vision = new FnClient(() => '{"facts":["A table is shown"],"change":"The table changed."}');
    const records = await runEval({
      client: writer,
      visionClient: vision,
      config,
      scenes: [scene('one', { images: { before: '/x/a.jpg', after: '/x/b.jpg' } })],
      levels: ['facts'],
      runs: 1,
      loadImage: (p) => `data:${p}`,
    });
    expect(records[0].ok).toBe(true);
    expect(vision.requests).toHaveLength(1);
    const question = writer.requests[0].messages[writer.requests[0].messages.length - 1];
    expect(String(question.content)).toContain('Seen on the screenshots:');
  });

  it('records a failure, keeps going and uses the reference as the previous narration', async () => {
    const client = new FnClient((_req, n) => (n === 1 ? 'nope' : narrationAnswer(n)));
    const records = await runEval({
      client,
      config,
      scenes: [scene('one', { reference: 'Reference for one is here.' }), scene('two')],
      levels: ['steps'],
      runs: 1,
      retries: 0,
    });
    expect(records[0].ok).toBe(false);
    expect(records[0].error).toContain('did not give a valid answer');
    expect(records[1].ok).toBe(true);
    const secondQuestion = client.requests[1].messages[client.requests[1].messages.length - 1];
    expect(String(secondQuestion.content)).toContain('- one: Reference for one is here.');
  });

  it('fails a scene without screenshots at level images', async () => {
    const client = new FnClient(() => narrationAnswer(1));
    const records = await runEval({ client, config, scenes: [scene('one')], levels: ['images'], runs: 1 });
    expect(records[0].ok).toBe(false);
    expect(records[0].error).toContain('no screenshots');
    expect(client.requests).toHaveLength(0);
  });
});

describe('summaries', () => {
  it('summarizes rates, averages, overlap and the most common problems per level', () => {
    const records = [
      record({ attempts: 1, overlap: 0.4 }),
      record({ attempts: 1, soft: ['mentions the number 12, which is not in the scene information'] }),
      record({ attempts: 2, overlap: 0.2 }),
      record({ ok: false, attempts: 0, narration: null, error: 'the model did not give a valid answer after 3 attempts: x' }),
    ];
    const [s] = summarizeEval(records);
    expect(s).toMatchObject({
      level: 'steps',
      scenes: 4,
      okRate: 0.75,
      firstTryRate: 0.5,
      softRate: 0.25,
      avgAttempts: 1.33,
      avgOverlap: 0.3,
      verdict: 'INADEQUATE',
    });
    expect(s.topProblems.map(([message]) => message)).toEqual([
      'mentions the number N, which is not in the scene information',
      'the model did not give a valid answer after N attempts: x',
    ]);
  });

  it('gives the verdicts at their boundaries', () => {
    expect(verdictFor(0.96, 0.7)).toBe('GOOD');
    expect(verdictFor(0.96, 0.5)).toBe('USABLE');
    expect(verdictFor(0.8, 0.1)).toBe('USABLE');
    expect(verdictFor(0.79, 1)).toBe('INADEQUATE');
  });

  it('measures the word overlap with a reference', () => {
    expect(wordOverlap('We apply the filter to the table', 'We apply the filter to the table')).toBe(1);
    expect(wordOverlap('Completely different words here', 'Nothing shared whatsoever today')).toBe(0);
  });

  it('formats a table with one row per level', () => {
    const text = formatEvalSummary(
      summarizeEval([record({ level: 'steps' }), record({ level: 'hint', attempts: 2 })]),
    );
    const rows = text.split('\n');
    expect(rows[0].split(/\s+/)).toEqual(['level', 'scenes', 'ok', 'first-try', 'soft', 'attempts', 'latency', 'tokens', 'overlap', 'verdict']);
    expect(rows[1].split(/\s+/)).toEqual(['steps', '1', '100%', '100%', '0%', '1', '1000', 'ms', '30', '-', 'GOOD']);
    expect(rows[2].split(/\s+/)[0]).toBe('hint');
  });

  it('renders a report with every narration next to its reference', () => {
    const report = renderEvalReport(
      { name: 'demo-a', writer: 'http://x/v1 model local', vision: null, runs: 1, date: '2026-11-02' },
      [
        record({ sceneId: 'one', narration: 'Generated text.', reference: 'My own text.' }),
        record({ sceneId: 'two', ok: false, narration: null, error: 'boom' }),
      ],
    );
    expect(report).toContain('# Narration evaluation: demo-a');
    expect(report).toContain('## Level: steps (');
    expect(report).toContain('- **one** (attempts 1, 1000 ms): Generated text.');
    expect(report).toContain('  - reference: My own text.');
    expect(report).toContain('- **two**: FAILED: boom');
  });
});

describe('types', () => {
  it('keeps FactsResult usable by callers', () => {
    const facts: FactsResult = { facts: ['a'], change: 'b' };
    expect(facts.facts).toHaveLength(1);
  });
});
