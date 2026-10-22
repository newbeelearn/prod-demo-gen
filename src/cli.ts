import { Command } from 'commander';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { resolveConfig } from './schemas/index';
import { collectStage, formatCollectSummary } from './stages/collect';
import { synthesizeStage, formatSynthesizeTable } from './stages/synthesize';
import { MockProvider } from './tts/mock-provider';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

const STAGES = ['record', 'captions', 'audio', 'render'] as const;

for (const stage of STAGES) {
  program
    .command(`${stage} <demo>`)
    .description(`run the ${stage} stage`)
    .action((demo: string) => {
      console.error(`pdg ${stage} ${demo}: not implemented yet`);
      process.exitCode = 2;
    });
}

program
  .command('collect <demo>')
  .description('run the test fast and extract scenes and narration into narration.json')
  .action((demo: string) => {
    console.log(formatCollectSummary(collectStage(demo)));
  });

program
  .command('synthesize <demo>')
  .description('turn narration.json into audio clips and durations.json (cached)')
  .option('--force', 're-synthesize every scene')
  .option('--only <id>', 're-synthesize one scene')
  .option('--mock', 'use the offline mock TTS (test tones, no server)')
  .action(async (demo: string, options: { force?: boolean; only?: string; mock?: boolean }) => {
    const rows = await synthesizeStage(demo, {
      force: options.force,
      only: options.only,
      provider: options.mock ? new MockProvider() : undefined,
    });
    console.log(formatSynthesizeTable(rows));
  });

program
  .command('doctor')
  .description('check the environment')
  .action(async () => {
    const config = resolveConfig({});
    const checks = [...runChecks(), await checkTts(config.tts.baseURL)];
    console.log(formatChecks(checks));
    process.exitCode = doctorExitCode(checks);
  });

program.parseAsync(process.argv).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
