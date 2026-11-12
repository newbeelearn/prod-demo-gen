import * as fs from 'node:fs';
import * as path from 'node:path';
import { productWarning } from '../ai/brief';
import { OpenAiChatClient, type LlmClient } from '../ai/llm';
import { generateProposal, type ProposedScene } from '../ai/propose';
import { loadConfig } from '../config-loader';
import { buildDir } from '../io';
import type { Config } from '../schemas/index';
import { applyDemoEdits, outlineDemo } from './spec-tools';

export interface ProposeOptions {
  root?: string;
  config?: Config;
  client?: LlmClient;
  apply?: boolean;
  dryRun?: boolean;
}

export interface ProposeResult {
  demo: string;
  scenes: (ProposedScene & { startsWith: string })[];
  notes: string[];
  warnings: string[];
  file: string | null;
  applied: number;
  attempts: number;
}

export async function proposeDemo(demo: string, opts: ProposeOptions = {}): Promise<ProposeResult> {
  if (opts.apply === true && opts.dryRun === true) {
    throw new Error('--apply needs the proposal file; do not combine it with --dry-run');
  }
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const outline = outlineDemo(demo, { root });
  const role = config.ai.propose.role;
  const settings = config.ai[role];
  const client = opts.client ?? new OpenAiChatClient(settings);

  const proposal = await generateProposal(client, config, outline.items, {
    retries: settings.retries,
    settingsPath: `ai.${role}`,
  });

  let file: string | null = null;
  if (opts.dryRun !== true && proposal.scenes.length > 0) {
    const dir = buildDir(demo, root);
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'proposal.json');
    const edits = proposal.scenes.map((s) => ({ insertBefore: s.insertBefore, id: s.id, ai: s.hint }));
    fs.writeFileSync(file, JSON.stringify({ basedOn: outline.fileHash, edits }, null, 2) + '\n');
    fs.appendFileSync(
      path.join(dir, 'ai-history.jsonl'),
      JSON.stringify({
        time: new Date().toISOString(),
        demo,
        kind: 'propose',
        baseURL: settings.baseURL,
        model: settings.model,
        attempts: proposal.attempts,
        scenes: proposal.scenes,
        notes: proposal.notes,
      }) + '\n',
    );
  }

  let applied = 0;
  if (opts.apply === true && file !== null) applied = applyDemoEdits(demo, file, { root }).inserted;

  const warning = productWarning(config);
  return {
    demo,
    scenes: proposal.scenes.map((s) => ({ ...s, startsWith: outline.items[s.insertBefore].summary })),
    notes: proposal.notes,
    warnings: warning === null ? [] : [warning],
    file,
    applied,
    attempts: proposal.attempts,
  };
}

export function formatPropose(result: ProposeResult): string {
  const lines: string[] = result.warnings.map((w) => `warning: ${w}`);
  for (const s of result.scenes) {
    lines.push(`[${s.insertBefore}] ${s.id}  ${s.hint}`, `      starts with: ${s.startsWith}`);
  }
  for (const note of result.notes) lines.push(`note: ${note}`);
  lines.push('');
  if (result.scenes.length === 0) {
    lines.push('no new scenes were proposed; nothing was written');
  } else if (result.applied > 0) {
    lines.push(`${result.applied} markers inserted into the spec; next: pdg narrate ${result.demo}`);
  } else if (result.file !== null) {
    const rel = path.relative(process.cwd(), result.file);
    lines.push(`written to ${rel}; to insert the markers: pdg apply ${result.demo} ${rel}`);
  } else {
    lines.push('(dry run: nothing was written)');
  }
  return lines.join('\n');
}
