import { assembleBrief, configWarnings, type Level } from '../ai/brief';
import { buildNarrationMessages, estimateTokens, formatMessages } from '../ai/prompt';
import { loadDemoEvidence } from '../ai/scenes';
import { loadConfig } from '../config-loader';
import type { Config } from '../schemas/index';

export interface BriefOptions {
  root?: string;
  config?: Config;
  scene?: string;
  level?: Level;
}

export function briefDemo(demo: string, opts: BriefOptions = {}): string {
  const root = opts.root ?? process.cwd();
  const config = opts.config ?? loadConfig(root, demo);
  const level = opts.level ?? 'text';
  const scenes = loadDemoEvidence(demo, root);
  if (opts.scene !== undefined && !scenes.some((s) => s.id === opts.scene)) {
    throw new Error(`scene "${opts.scene}" not found (scenes: ${scenes.map((s) => s.id).join(', ')})`);
  }

  const sections: string[] = [];
  const previous: { id: string; narration: string }[] = [];
  scenes.forEach((scene, index) => {
    const selected = opts.scene === undefined || opts.scene === scene.id;
    if (selected) {
      const brief = assembleBrief(config, scene, index, scenes.length, previous);
      if (level === 'facts') {
        brief.facts = { facts: ['(the vision model would list what it sees here)'], change: '(and what changed)' };
      }
      const messages = buildNarrationMessages(brief, level, () => 'data:image/jpeg;base64,');
      const estimate = estimateTokens(messages);
      sections.push(
        [
          `===== scene ${scene.id} (level ${level}) =====`,
          formatMessages(messages),
          `----- about ${estimate.textTokens} text tokens, ${estimate.images} images -----`,
        ].join('\n'),
      );
    }
    if (scene.reference !== null) previous.push({ id: scene.id, narration: scene.reference });
  });
  const warnings = configWarnings(config)
    .map((w) => `warning: ${w}\n\n`)
    .join('');
  return warnings + sections.join('\n\n');
}
