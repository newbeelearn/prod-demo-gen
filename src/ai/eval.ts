import { z } from 'zod';
import { AiSceneSchema, type Config } from '../schemas/index';
import { assembleBrief, type Level } from './brief';
import { contentWords, jaccard } from './checks';
import type { LlmClient } from './llm';
import { generateNarration, observeFacts, type FactsCache } from './narration';
import type { EvalScene } from './scenes';

export const EvalFixtureSchema = z.object({
  name: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  context: z.string().optional(),
  scenes: z
    .array(
      z.object({
        id: z.string().min(1),
        steps: z.array(z.string()),
        ai: AiSceneSchema.nullable().optional(),
        textBefore: z.string().nullable().optional(),
        textAfter: z.string().nullable().optional(),
        reference: z.string().nullable().optional(),
      }),
    )
    .min(1),
});

export type EvalFixture = z.output<typeof EvalFixtureSchema>;

export interface EvalRecord {
  level: Level;
  run: number;
  sceneId: string;
  ok: boolean;
  attempts: number;
  latencyMs: number;
  completionTokens: number;
  narration: string | null;
  soft: string[];
  error: string | null;
  reference: string | null;
  overlap: number | null;
}

export interface RunEvalOptions {
  client: LlmClient;
  visionClient?: LlmClient;
  config: Config;
  scenes: EvalScene[];
  levels: Level[];
  runs: number;
  retries?: number;
  loadImage?: (path: string) => string;
  factsCache?: FactsCache;
  modelKey?: string;
  onProgress?: (line: string) => void;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function wordOverlap(a: string, b: string): number {
  return round2(jaccard(new Set(contentWords(a)), new Set(contentWords(b))));
}

export async function runEval(o: RunEvalOptions): Promise<EvalRecord[]> {
  const records: EvalRecord[] = [];
  for (const level of o.levels) {
    for (let run = 1; run <= o.runs; run++) {
      const previous: { id: string; narration: string }[] = [];
      for (let i = 0; i < o.scenes.length; i++) {
        const scene = o.scenes[i];
        const brief = assembleBrief(o.config, scene, i, o.scenes.length, previous);
        const started = Date.now();
        const base = { level, run, sceneId: scene.id, reference: scene.reference };
        try {
          if ((level === 'facts' || level === 'images') && scene.images === null) {
            throw new Error('no screenshots for this scene (run "pdg observe")');
          }
          if (level === 'facts') {
            if (o.visionClient === undefined) throw new Error('no vision client configured');
            brief.facts = await observeFacts(o.visionClient, brief, {
              retries: o.retries,
              loadImage: o.loadImage,
              cache: o.factsCache,
              modelKey: o.modelKey,
            });
          }
          const result = await generateNarration(o.client, brief, level, {
            retries: o.retries,
            loadImage: o.loadImage,
          });
          previous.push({ id: scene.id, narration: result.narration });
          records.push({
            ...base,
            ok: true,
            attempts: result.attempts,
            latencyMs: Date.now() - started,
            completionTokens: result.completionTokens,
            narration: result.narration,
            soft: result.soft,
            error: null,
            overlap: scene.reference !== null ? wordOverlap(result.narration, scene.reference) : null,
          });
          o.onProgress?.(`${level} run ${run} ${scene.id}: ok`);
        } catch (e) {
          records.push({
            ...base,
            ok: false,
            attempts: 0,
            latencyMs: Date.now() - started,
            completionTokens: 0,
            narration: null,
            soft: [],
            error: (e as Error).message,
            overlap: null,
          });
          if (scene.reference !== null) previous.push({ id: scene.id, narration: scene.reference });
          o.onProgress?.(`${level} run ${run} ${scene.id}: failed`);
        }
      }
    }
  }
  return records;
}

export type Verdict = 'GOOD' | 'USABLE' | 'INADEQUATE';

export function verdictFor(okRate: number, firstTryRate: number): Verdict {
  if (okRate >= 0.95 && firstTryRate >= 0.6) return 'GOOD';
  if (okRate >= 0.8) return 'USABLE';
  return 'INADEQUATE';
}

export interface LevelSummary {
  level: Level;
  scenes: number;
  okRate: number;
  firstTryRate: number;
  softRate: number;
  avgAttempts: number;
  avgLatencyMs: number;
  avgCompletionTokens: number;
  avgOverlap: number | null;
  verdict: Verdict;
  topProblems: [string, number][];
}

function normalizeProblem(message: string): string {
  return message.replace(/\([^)]*\)/g, '').replace(/\d+/g, 'N').trim().slice(0, 80);
}

export function summarizeEval(records: EvalRecord[]): LevelSummary[] {
  const levels = [...new Set(records.map((r) => r.level))];
  return levels.map((level) => {
    const rs = records.filter((r) => r.level === level);
    const ok = rs.filter((r) => r.ok);
    const rate = (n: number): number => (rs.length === 0 ? 0 : n / rs.length);
    const avg = (xs: number[]): number => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
    const overlaps = ok.map((r) => r.overlap).filter((x): x is number => x !== null);
    const counts = new Map<string, number>();
    for (const r of rs) {
      for (const message of [...(r.error !== null ? [r.error] : []), ...r.soft]) {
        const key = normalizeProblem(message);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    const okRate = rate(ok.length);
    const firstTryRate = rate(ok.filter((r) => r.attempts === 1).length);
    return {
      level,
      scenes: rs.length,
      okRate,
      firstTryRate,
      softRate: rate(ok.filter((r) => r.soft.length > 0).length),
      avgAttempts: round2(avg(ok.map((r) => r.attempts))),
      avgLatencyMs: Math.round(avg(rs.map((r) => r.latencyMs))),
      avgCompletionTokens: Math.round(avg(ok.map((r) => r.completionTokens))),
      avgOverlap: overlaps.length > 0 ? round2(avg(overlaps)) : null,
      verdict: verdictFor(okRate, firstTryRate),
      topProblems: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3),
    };
  });
}

export function formatEvalSummary(summaries: LevelSummary[]): string {
  const pct = (x: number): string => `${Math.round(x * 100)}%`;
  const row = (cells: string[]): string =>
    [8, 7, 6, 10, 6, 9, 10, 7, 8]
      .map((width, i) => cells[i].padEnd(width))
      .join('  ')
      .concat('  ', cells[9]);
  const lines = [row(['level', 'scenes', 'ok', 'first-try', 'soft', 'attempts', 'latency', 'tokens', 'overlap', 'verdict'])];
  for (const s of summaries) {
    lines.push(
      row([
        s.level,
        String(s.scenes),
        pct(s.okRate),
        pct(s.firstTryRate),
        pct(s.softRate),
        String(s.avgAttempts),
        `${s.avgLatencyMs} ms`,
        String(s.avgCompletionTokens),
        s.avgOverlap === null ? '-' : String(s.avgOverlap),
        s.verdict,
      ]),
    );
  }
  for (const s of summaries) {
    if (s.topProblems.length > 0) {
      lines.push(`  ${s.level}: ${s.topProblems.map(([message, n]) => `${n}x ${message}`).join('; ')}`);
    }
  }
  return lines.join('\n');
}

export interface ReportMeta {
  name: string;
  writer: string;
  vision: string | null;
  runs: number;
  date: string;
}

export function renderEvalReport(meta: ReportMeta, records: EvalRecord[]): string {
  const summaries = summarizeEval(records);
  const lines: string[] = [
    `# Narration evaluation: ${meta.name}`,
    '',
    `- date: ${meta.date}`,
    `- writer model: ${meta.writer}`,
    ...(meta.vision !== null ? [`- vision model: ${meta.vision}`] : []),
    `- runs per level: ${meta.runs}`,
    '',
    '```',
    formatEvalSummary(summaries),
    '```',
    '',
    'The numbers say whether the output is usable. Read the narrations below to judge the quality.',
  ];
  for (const s of summaries) {
    lines.push('', `## Level: ${s.level} (${s.verdict})`);
    const runs = [...new Set(records.filter((r) => r.level === s.level).map((r) => r.run))];
    for (const run of runs) {
      lines.push('', `### Run ${run}`);
      for (const r of records.filter((x) => x.level === s.level && x.run === run)) {
        if (r.ok) {
          lines.push(`- **${r.sceneId}** (attempts ${r.attempts}, ${r.latencyMs} ms): ${r.narration}`);
          for (const soft of r.soft) lines.push(`  - soft: ${soft}`);
        } else {
          lines.push(`- **${r.sceneId}**: FAILED: ${r.error}`);
        }
        if (r.reference !== null) lines.push(`  - reference: ${r.reference}`);
      }
    }
  }
  return lines.join('\n') + '\n';
}
