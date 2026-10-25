import { Command } from 'commander';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { resolveConfig } from './schemas/index';
import { collectStage, formatCollectSummary } from './stages/collect';
import { synthesizeStage, formatSynthesizeTable } from './stages/synthesize';
import { MockProvider } from './tts/mock-provider';
import { recordStage, formatRecordSummary, findOverruns } from './stages/record';
import { calibrateStage, formatCalibration } from './stages/calibrate';
import { captionsStage } from './stages/captions';
import { audioStage } from './stages/audio';
import { renderStage } from './stages/render';
import { verifySyncStage, formatSyncReport } from './stages/verify-sync';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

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
  .command('record <demo>')
  .description('record video.webm and timeline.json (needs collected narration and synthesized audio)')
  .option('--headed', 'show the browser window')
  .action((demo: string, options: { headed?: boolean }) => {
    const timeline = recordStage(demo, { headed: options.headed });
    console.log(formatRecordSummary(timeline));
    for (const warning of findOverruns(timeline)) console.warn(`warning: ${warning}`);
  });

program
  .command('calibrate')
  .description('measure the video/timeline sync offset and suggest syncOffsetMs')
  .option('--runs <n>', 'number of recordings', '3')
  .action((options: { runs: string }) => {
    const runs = Number.parseInt(options.runs, 10);
    if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
    console.log(formatCalibration(calibrateStage(runs)));
  });

program
  .command('captions <demo>')
  .description('build captions.srt from timeline.json')
  .action((demo: string) => {
    const result = captionsStage(demo);
    console.log(`${demo}: ${result.cues.length} cues -> ${result.file}`);
    if (result.cues.length === 0) console.warn('warning: no narrated scenes, captions.srt is empty');
  });

program
  .command('audio <demo>')
  .description('build narration.wav: the audio clips placed on the recorded timeline')
  .action((demo: string) => {
    const result = audioStage(demo);
    console.log(`${demo}: ${result.clips} clips -> ${result.file} (${result.totalMs} ms)`);
  });

program
  .command('render <demo>')
  .description('burn captions, add the narration and encode demo.mp4')
  .option('--draft', 'fast low-resolution preview (demo.draft.mp4)')
  .option('--dry-run', 'print the ffmpeg command without running it')
  .action((demo: string, options: { draft?: boolean; dryRun?: boolean }) => {
    const result = renderStage(demo, { draft: options.draft, dryRun: options.dryRun });
    for (const warning of result.warnings) console.warn(`warning: ${warning}`);
    if (result.ran) console.log(`${demo}: rendered ${result.file} (${result.totalMs} ms)`);
    else console.log(result.command);
  });

program
  .command('verify-sync')
  .description('record a flash+beep demo and check that video and narration audio line up')
  .action(async () => {
    console.log(formatSyncReport(await verifySyncStage()));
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
