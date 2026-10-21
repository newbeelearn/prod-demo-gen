import { Command } from 'commander';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { resolveConfig } from './schemas/index';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

const STAGES = ['collect', 'synthesize', 'record', 'captions', 'audio', 'render'] as const;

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