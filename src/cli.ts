import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Command } from 'commander';
import { loadConfig } from './config-loader';
import { renderConfigReference, renderConfigSchema } from './config-docs';
import { formatMigrate, migrateConfigs } from './config-migrate';
import { setResult, writeResultFile } from './result-file';
import { createUiServer } from './ui/server';
import { capabilities, formatCapabilities } from './capabilities';
import { runChecks, checkTts, formatChecks, doctorExitCode } from './doctor';
import { buildDir } from './io';
import { appendLog } from './pipeline/manifest';
import { STAGE_NAMES, formatRunReport, runPipeline, type StageName } from './pipeline/orchestrator';
import { buildStages } from './pipeline/real-stages';
import { scaffoldDemo } from './scaffold';
import { resolveConfig } from './schemas/index';
import { audioStage } from './stages/audio';
import { calibrateStage, formatCalibration } from './stages/calibrate';
import { captionsStage } from './stages/captions';
import { collectStage, formatCollectSummary } from './stages/collect';
import { formatLint, lintDemo } from './stages/lint';
import { previewStage } from './stages/preview';
import { findOverruns, formatRecordSummary, recordStage } from './stages/record';
import { outputsStage } from './stages/outputs';
import { renderStage } from './stages/render';
import { formatSynthesizeTable, synthesizeStage } from './stages/synthesize';
import { formatStatus, statusStage } from './stages/status';
import { formatOutline } from './ast/outline';
import {
  applyDemoEdits,
  editDemoScene,
  outlineDemo,
  removeDemoScene,
  scaffoldDemoMarkers,
  sceneChangeFromFlags,
} from './stages/spec-tools';
import { formatSyncReport, verifySyncStage } from './stages/verify-sync';
import { DEFAULT_CHECK_TEXT, formatTtsCheck, ttsCheck } from './stages/tts-check';
import { MockProvider } from './tts/mock-provider';
import { formatObserveSummary, observeStage } from './stages/observe';
import { formatLlmCheck, llmCheck } from './stages/llm-check';
import { formatToolCheck, toolCheck, type Thinking } from './stages/tool-check';
import { LEVELS, type Level } from './ai/brief';
import { formatEvalSummary } from './ai/eval';
import { briefDemo } from './stages/brief';
import { showConfig } from './stages/config-show';
import { formatNarrate, narrateDemo } from './stages/narrate';
import { formatPropose, proposeDemo } from './stages/propose';
import { codegenDemo, formatCodegen } from './stages/codegen';
import { authorProbe, formatProbe } from './stages/author-probe';
import { authorDemo, formatAuthor, readGoals } from './stages/author';
import { formatStitch, recordedFileOf, stitchDemo, stitchModeFromFlags } from './stages/stitch';
import { evalNarration, listFixtures } from './stages/eval-narration';
import { DEMO_LIST, evalDemos, listEvalDemos, renderDemoEvalReport } from './stages/eval-demos';

const program = new Command();
program
  .name('pdg')
  .description('Narrated demo videos from Playwright tests')
  .version('0.1.0');

program
  .command('new <name>')
  .description('create demos/<name>/ with a spec skeleton and a per-demo config')
  .option('--url <url>', 'start URL of the demo', 'http://localhost:3000/')
  .action((name: string, options: { url: string }) => {
    const files = scaffoldDemo(name, options.url);
    setResult({ files });
    for (const file of files) console.log(`created ${file}`);
    console.log(`next: paste your codegen lines into demos/${name}/${name}.spec.ts, then run: pdg run ${name}`);
  });

program
  .command('run <demo>')
  .description('run the whole pipeline, skipping stages whose inputs did not change')
  .option('--from <stage>', 'start at this stage (it is always re-run)')
  .option('--to <stage>', 'stop after this stage')
  .option('--force', 're-run every selected stage')
  .option('--mock', 'use the offline mock TTS')
  .option('--draft', 'render a quick low-resolution preview')
  .option('--headed', 'show the browser while recording')
  .option('--redo-audio <ids>', 'synthesize the audio of these scenes again even if nothing changed, comma separated')
  .option('--narrate', 'write narration for scenes with an ai option first (pdg narrate), then run the pipeline')
  .action(
    async (
      demo: string,
      options: {
        from?: string;
        to?: string;
        force?: boolean;
        mock?: boolean;
        draft?: boolean;
        headed?: boolean;
        redoAudio?: string;
        narrate?: boolean;
      },
    ) => {
      const stageName = (value: string | undefined, flag: string): StageName | undefined => {
        if (value === undefined) return undefined;
        if (!(STAGE_NAMES as readonly string[]).includes(value)) {
          throw new Error(`${flag}: unknown stage "${value}" (use ${STAGE_NAMES.join(', ')})`);
        }
        return value as StageName;
      };
      const from = stageName(options.from, '--from');
      const to = stageName(options.to, '--to');

      const root = process.cwd();
      const config = loadConfig(root, demo);
      const dir = buildDir(demo, root);
      const log = (line: string): void => {
        console.log(line);
        appendLog(dir, line);
      };
      appendLog(dir, `--- run ${new Date().toISOString()} ---`);
      const narrated = options.narrate ? await narrateDemo(demo, { log }) : null;
      if (narrated !== null) log(formatNarrate(narrated));
      const stages = buildStages(demo, {
        root,
        config,
        mock: options.mock,
        draft: options.draft,
        headed: options.headed,
        redoAudio: options.redoAudio === undefined ? undefined : options.redoAudio.split(',').map((s) => s.trim()).filter((s) => s !== ''),
        log,
      });
      const rows = await runPipeline(stages, dir, { from, to, force: options.force });
      setResult({ narrate: narrated, rows });
      log(formatRunReport(rows));
    },
  );

program
  .command('status <demo>')
  .description('show which pipeline stages are up to date and which would run again, without running anything')
  .action((demo: string) => {
    const rows = statusStage(demo);
    setResult({ stages: rows });
    console.log(formatStatus(demo, rows));
  });

program
  .command('lint <demo>')
  .description('check narration, audio and recording for problems')
  .option('--strict', 'exit with code 1 when there are warnings')
  .action((demo: string, options: { strict?: boolean }) => {
    const issues = lintDemo(demo);
    setResult({ issues });
    console.log(formatLint(issues));
    if (options.strict && issues.length > 0) process.exitCode = 1;
  });

program
  .command('preview <demo>')
  .description('write .build/<demo>/preview.html for reviewing narration, audio and video')
  .action((demo: string) => {
    const file = previewStage(demo);
    setResult({ file });
    console.log(`wrote ${file}`);
  });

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
  .command('outputs <demo>')
  .description('make the other shapes, the GIF, the poster and the review sheet that the outputs and review settings ask for')
  .option('--draft', 'make them from demo.draft.mp4 (the shapes as quick drafts too)')
  .option('--headed', 'show the browser while a format is recorded again')
  .action(async (demo: string, options: { draft?: boolean; headed?: boolean }) => {
    const result = await outputsStage(demo, { draft: options.draft, headed: options.headed, log: (line) => console.log(line) });
    setResult({ outputs: result });
    for (const warning of result.warnings) console.warn(`warning: ${warning}`);
    if (result.items.length === 0) console.log(`${demo}: no outputs asked for (see outputs and review in the settings)`);
    for (const item of result.items) console.log(`  ${item.kind.padEnd(7)} ${path.join(buildDir(demo), item.file)}`);
  });

program
  .command('verify-sync')
  .description('record a flash+beep demo and check that video and narration audio line up')
  .action(async () => {
    console.log(formatSyncReport(await verifySyncStage()));
  });

program
  .command('config-docs')
  .description('print the settings reference (markdown), or the JSON schema of the config files with --schema')
  .option('--schema', 'print the JSON schema (the content of pdg.config.schema.json)')
  .action((options: { schema?: boolean }) => {
    process.stdout.write(options.schema ? renderConfigSchema() : renderConfigReference());
  });

program
  .command('config-migrate')
  .description('convert pdg.config.ts and demos/*/demo.config.ts into JSON files and delete the .ts files')
  .action(() => {
    const rows = migrateConfigs();
    setResult({ rows });
    console.log(formatMigrate(rows));
  });

program
  .command('tts-check')
  .description('synthesize one sentence with the configured TTS server and report format, duration and speaking rate')
  .option('--text <sentence>', 'the sentence to speak', DEFAULT_CHECK_TEXT)
  .option('--voice <name>', 'voice to try instead of the configured one')
  .option('--model <name>', 'model to try instead of the configured one')
  .option('--speed <n>', 'speed to try instead of the configured one')
  .option('--demo <name>', 'use the settings of this demo (demo.config.json)')
  .action(
    async (options: { text: string; voice?: string; model?: string; speed?: string; demo?: string }) => {
      const root = process.cwd();
      const speed = options.speed === undefined ? undefined : Number(options.speed);
      if (speed !== undefined && !(speed > 0)) throw new Error('--speed must be a positive number');
      const result = await ttsCheck({
        root,
        config: loadConfig(root, options.demo),
        text: options.text,
        voice: options.voice,
        model: options.model,
        speed,
      });
      console.log(formatTtsCheck(result));
    },
  );

program
  .command('outline <demo>')
  .description('list the statements of the demo test with indexes and hash anchors (where scene markers can go)')
  .option('--json', 'print JSON (fileHash and items)')
  .action((demo: string, options: { json?: boolean }) => {
    const result = outlineDemo(demo);
    setResult(result);
    console.log(options.json ? JSON.stringify(result, null, 2) : formatOutline(result.items));
  });

program
  .command('apply <demo> <edits>')
  .description('insert scene markers from a JSON edits file (never changes existing text)')
  .option('--dry-run', 'print the resulting file instead of writing it')
  .action((demo: string, editsFile: string, options: { dryRun?: boolean }) => {
    const result = applyDemoEdits(demo, editsFile, { dryRun: options.dryRun });
    setResult(result);
    console.log(options.dryRun ? result.text : `${demo}: inserted ${result.inserted} markers`);
  });

program
  .command('scaffold <demo>')
  .description('insert silent placeholder scene markers every N statements')
  .option('--every <n>', 'statements per scene', '5')
  .option('--dry-run', 'print the resulting file instead of writing it')
  .action((demo: string, options: { every: string; dryRun?: boolean }) => {
    const every = Number.parseInt(options.every, 10);
    const result = scaffoldDemoMarkers(demo, every, { dryRun: options.dryRun });
    setResult(result);
    console.log(options.dryRun ? result.text : `${demo}: inserted ${result.inserted} markers`);
  });

const evalCommand = program.command('eval').description('measure how well the AI steps work');

evalCommand
  .command('narration')
  .description('generate narration for demo or fixture scenes at several evidence levels and report pass rates')
  .option('--demo <name>', 'use a real demo (needs pdg observe; its own narrations are the references)')
  .option('--fixture <name>', 'a fixture in evals/narration (default: all fixtures)')
  .option('--levels <list>', 'comma separated: steps, hint, text, facts, images', 'steps,hint,text')
  .option('--runs <n>', 'runs per level', '2')
  .option('--role <role>', 'model role that writes: narration, implementer or vision', 'narration')
  .action(
    async (options: { demo?: string; fixture?: string; levels: string; runs: string; role: string }) => {
      const levels = options.levels.split(',').map((l) => l.trim()) as Level[];
      for (const level of levels) {
        if (!LEVELS.includes(level)) throw new Error(`--levels: unknown level "${level}" (use ${LEVELS.join(', ')})`);
      }
      const runs = Number.parseInt(options.runs, 10);
      if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
      if (options.role !== 'narration' && options.role !== 'implementer' && options.role !== 'vision') {
        throw new Error('--role must be narration, implementer or vision');
      }
      const root = process.cwd();
      const sources = options.demo !== undefined ? [undefined] : options.fixture !== undefined ? [options.fixture] : listFixtures(root);
      if (sources.length === 0) throw new Error('no fixtures found in evals/narration');
      for (const fixture of sources) {
        const outcome = await evalNarration({
          root,
          demo: options.demo,
          fixture,
          levels,
          runs,
          role: options.role,
          log: (line) => console.error(`  ${line}`),
        });
        console.log(`\n${outcome.name}`);
        console.log(formatEvalSummary(outcome.summaries));
        console.log(`report: ${outcome.reportFile}`);
      }
    },
  );

evalCommand
  .command('demos [names...]')
  .description('record whole demos (default: the ones in evals/demos.txt) with mock speech and report which pass; for CI')
  .option('--real-speech', 'use the speech server of tts.baseURL instead of the mock')
  .option('--draft', 'quick draft renders')
  .option('--report <file>', 'also write the report (markdown) to this file')
  .action((names: string[], options: { realSpeech?: boolean; draft?: boolean; report?: string }) => {
    const root = process.cwd();
    const list = names.length > 0 ? names : listEvalDemos(root);
    if (list.length === 0) throw new Error(`no demos given and none listed in ${DEMO_LIST}`);
    const mock = options.realSpeech !== true;
    const rows = evalDemos(list, { root, mock, draft: options.draft, log: (line) => console.error(`  ${line}`) });
    const report = renderDemoEvalReport(rows, { date: new Date().toISOString(), mock, draft: options.draft === true });
    if (options.report !== undefined) fs.writeFileSync(options.report, report);
    setResult({ demos: rows });
    console.log(report);
    const failed = rows.filter((r) => r.state === 'failed');
    if (failed.length > 0) throw new Error(`${failed.length} of ${rows.length} demos failed: ${failed.map((r) => r.demo).join(', ')}`);
  });

program
  .command('brief <demo>')
  .description('print the exact messages the narration model would get for each scene (no model call; needs pdg observe)')
  .option('--scene <id>', 'only this scene')
  .option('--level <level>', 'steps, hint, text, facts or images', 'text')
  .action((demo: string, options: { scene?: string; level: string }) => {
    if (!LEVELS.includes(options.level as Level)) {
      throw new Error(`--level: unknown level "${options.level}" (use ${LEVELS.join(', ')})`);
    }
    console.log(briefDemo(demo, { scene: options.scene, level: options.level as Level }));
  });

program
  .command('narrate <demo>')
  .description('write narration for scenes that have an ai option and no narration yet (observes the demo first when needed)')
  .option('--level <level>', 'steps, hint, text, facts or images (default: ai.level)')
  .option('--dry-run', 'print the narrations without writing the spec')
  .option('--samples <n>', 'print n alternative narrations per scene and write nothing', '1')
  .option('--regenerate <ids>', 'also (re)write these scenes, comma separated')
  .option('--rewrite', 'also rewrite scenes that already have a narration, using it as the hint')
  .option('--instruction <text>', 'with --regenerate: what to change, for example "shorter, mention the export button" (the current narration is given to the model)')
  .option('--caption', 'with --regenerate: write a short on-screen caption instead; the narration and the audio stay as they are')
  .option('--show-reasoning', 'print the reasoning of the model (only when it thinks)')
  .option('--thinking [tokens]', 'let the model think in this run (answer limit in tokens, default 8192) and show its reasoning; slow')
  .action(
    async (
      demo: string,
      options: {
        level?: string;
        dryRun?: boolean;
        samples: string;
        regenerate?: string;
        rewrite?: boolean;
        instruction?: string;
        caption?: boolean;
        showReasoning?: boolean;
        thinking?: string | boolean;
      },
    ) => {
      if (options.level !== undefined && !LEVELS.includes(options.level as Level)) {
        throw new Error(`--level: unknown level "${options.level}" (use ${LEVELS.join(', ')})`);
      }
      const samples = Number.parseInt(options.samples, 10);
      if (!Number.isInteger(samples) || samples < 1) throw new Error('--samples must be a positive integer');
      const thinkingTokens =
        options.thinking === undefined ? undefined : options.thinking === true ? 8192 : Number.parseInt(options.thinking as string, 10);
      if (thinkingTokens !== undefined && !(thinkingTokens > 0)) throw new Error('--thinking must be a number of tokens');
      const result = await narrateDemo(demo, {
        level: options.level as Level | undefined,
        dryRun: options.dryRun,
        samples,
        regenerate: options.regenerate === undefined ? [] : options.regenerate.split(',').map((s) => s.trim()),
	rewrite: options.rewrite,
        instruction: options.instruction,
        caption: options.caption,
        thinking: thinkingTokens,
        log: (line) => console.error(line),
      });
      setResult(result);
      console.log(formatNarrate(result, { showReasoning: options.showReasoning === true || thinkingTokens !== undefined }));
    },
  );

program
  .command('config-show [section]')
  .description('print the effective settings of a demo (global config merged with its demo config), API keys masked')
  .option('--demo <name>', 'merge demos/<name>/demo.config.json')
  .action((section: string | undefined, options: { demo?: string }) => {
    console.log(showConfig({ demo: options.demo, section }));
  });

program
  .command('propose <demo>')
  .description('let the model propose scene markers (ids and hints) for the statements of the demo test')
  .option('--apply', 'insert the proposed markers into the spec right away')
  .option('--dry-run', 'print the proposal and write nothing')
  .action(async (demo: string, options: { apply?: boolean; dryRun?: boolean }) => {
    const result = await proposeDemo(demo, { apply: options.apply, dryRun: options.dryRun });
    setResult(result);
    console.log(formatPropose(result));
  });

program
  .command('stitch <demo> [file]')
  .description('insert the statements of a Playwright codegen file into the demo spec (default file: .build/<demo>/codegen.ts)')
  .option('--append', 'insert before demo.end()')
  .option('--after <scene>', 'insert at the end of that scene')
  .option('--replace <scene>', 'replace the statements of that scene')
  .option('--dry-run', 'print the resulting spec and write nothing')
  .action(
    async (
      demo: string,
      file: string | undefined,
      options: { append?: boolean; after?: string; replace?: string; dryRun?: boolean },
    ) => {
      const result = await stitchDemo(demo, { file, mode: stitchModeFromFlags(options), dryRun: options.dryRun });
      setResult(result);
      console.log(options.dryRun && result.text !== null ? result.text : formatStitch(result));
    },
  );

program
  .command('codegen <demo>')
  .description('record with Playwright codegen (viewport of the demo) and stitch the recording into the demo spec')
  .option('--url <url>', 'start URL (creates a bare demo when the demo does not exist yet)')
  .option('--no-stitch', 'only record; leave .build/<demo>/codegen.ts for a manual merge')
  .option('--append', 'insert before demo.end()')
  .option('--after <scene>', 'insert at the end of that scene')
  .option('--replace <scene>', 'replace the statements of that scene')
  .option('--dry-run', 'show what would be stitched and write nothing')
  .option('--load-storage <file>', 'start logged in: a storage state file saved by --save-storage')
  .option('--save-storage <file>', 'save cookies and local storage when the browser closes')
  .option(
    '--arg <value>',
    'extra argument for playwright codegen (repeatable)',
    (value: string, previous: string[]) => previous.concat([value]),
    [] as string[],
  )
  .action(
    async (
      demo: string,
      options: {
        url?: string;
        stitch?: boolean;
        append?: boolean;
        after?: string;
        replace?: string;
        dryRun?: boolean;
        loadStorage?: string;
        saveStorage?: string;
        arg: string[];
      },
    ) => {
      const result = await codegenDemo(demo, {
        url: options.url,
        noStitch: options.stitch === false,
        mode: stitchModeFromFlags(options),
        dryRun: options.dryRun,
        loadStorage: options.loadStorage,
        saveStorage: options.saveStorage,
        extra: options.arg,
      });
      setResult(result);
      console.log(formatCodegen(result));
    },
  );

program
  .command('author-probe <url>')
  .description('probe: let the model operate a page toward a goal and print what it would do (nothing is written to a spec)')
  .requiredOption('--goal <text>', 'what the model should achieve on the page')
  .option('--demo <name>', 'use the settings of demos/<name>/demo.config.json')
  .option('--execute', 'really perform the actions and continue until the goal is reached')
  .option('--steps <n>', 'most steps with --execute (default: ai.author.maxSteps)')
  .option('--headed', 'show the browser')
  .option('--vision <mode>', 'give the model a screenshot of the page: off or screenshot; default: ai.author.vision')
  .option('--codegen', 'write the statements that worked to .build/<demo>/codegen.ts (needs --demo); insert them with pdg stitch')
  .option('--load-storage <file>', 'start logged in with a storage state file')
  .option('--out <file>', 'where to write the details (default: .build/author-probe.json)')
  .action(
    async (
      url: string,
      options: {
        goal: string;
        demo?: string;
        execute?: boolean;
        steps?: string;
        vision?: string;
        codegen?: boolean;
        headed?: boolean;
        loadStorage?: string;
        out?: string;
      },
    ) => {
      const steps = options.steps === undefined ? undefined : Number.parseInt(options.steps, 10);
      if (steps !== undefined && !(steps >= 1)) throw new Error('--steps must be a positive number');
      if (options.codegen === true && options.demo === undefined) throw new Error('--codegen needs --demo <name>');
      if (options.vision !== undefined && !['off', 'screenshot'].includes(options.vision)) {
        throw new Error('--vision must be off or screenshot');
      }
      const result = await authorProbe({
        url,
        goal: options.goal,
        demo: options.demo,
        execute: options.execute,
        vision: options.vision as 'off' | 'screenshot' | undefined,
        codegen: options.codegen === true && options.demo !== undefined ? recordedFileOf(options.demo) : undefined,
        steps,
        headed: options.headed,
        loadStorage: options.loadStorage,
        out: options.out,
      });
      console.log(formatProbe(result));
    },
  );

program
  .command('author <demo>')
  .description('let the model operate the page for one or more goals, record the steps and stitch them into the demo spec (one scene per goal)')
  .option('--url <url>', 'start URL (creates a bare demo when the demo does not exist yet)')
  .option(
    '--goal <text>',
    'a goal in plain words (repeatable; each goal becomes a scene)',
    (value: string, previous: string[]) => previous.concat([value]),
    [] as string[],
  )
  .option('--goals-file <file>', 'a text file with one goal per line (empty lines and lines starting with # are ignored)')
  .option('--steps <n>', 'most steps per goal (default: ai.author.maxSteps)')
  .option('--vision <mode>', 'give the model a screenshot of the page: off or screenshot; default: ai.author.vision')
  .option('--headed', 'show the browser')
  .option('--load-storage <file>', 'start logged in with a storage state file')
  .option('--append', 'insert before demo.end()')
  .option('--after <scene>', 'insert at the end of that scene')
  .option('--replace <scene>', 'replace the statements of that scene (takes exactly one goal; the goal becomes the scene\'s ai hint)')
  .option('--fresh', 'start from the URL; without it --append, --after and --replace first replay the spec up to that point')
  .option('--dry-run', 'record the steps but do not change the spec')
  .option('--narrate', 'run pdg narrate afterwards (writes narrations for the new scenes)')
  .action(
    async (
      demo: string,
      options: {
        url?: string;
        goal: string[];
        goalsFile?: string;
        steps?: string;
        vision?: string;
        headed?: boolean;
        loadStorage?: string;
        append?: boolean;
        after?: string;
        replace?: string;
        fresh?: boolean;
        dryRun?: boolean;
        narrate?: boolean;
      },
    ) => {
      const goals = [...options.goal, ...(options.goalsFile !== undefined ? readGoals(options.goalsFile) : [])];
      const steps = options.steps === undefined ? undefined : Number.parseInt(options.steps, 10);
      if (steps !== undefined && !(steps >= 1)) throw new Error('--steps must be a positive number');
      if (options.vision !== undefined && !['off', 'screenshot'].includes(options.vision)) {
        throw new Error('--vision must be off or screenshot');
      }
      const result = await authorDemo(demo, {
        goals,
        url: options.url,
        steps,
        vision: options.vision as 'off' | 'screenshot' | undefined,
        headed: options.headed,
        loadStorage: options.loadStorage,
        mode: stitchModeFromFlags(options),
        fresh: options.fresh,
        dryRun: options.dryRun,
      });
      setResult({ author: result, narrate: null });
      console.log(formatAuthor(result));
      if (options.narrate === true && result.stitched !== null && !result.stitched.dryRun && !result.stitched.cancelled) {
        const narrated = await narrateDemo(demo, {});
        setResult({ author: result, narrate: narrated });
        console.log(formatNarrate(narrated));
      }
    },
  );

program
  .command('scene <demo> <id>')
  .description('change or remove one scene marker in the spec (narration, caption, spoken text, voice, pauses, ai hint, zoom, id)')
  .option('--narration <text>', 'new narration (also the caption unless --caption is set)')
  .option('--silent', 'remove the narration (a silent scene)')
  .option('--caption <text>', 'on-screen text when it should differ from the narration')
  .option('--tts <text>', 'text sent to the speech engine')
  .option('--voice <name>', 'a voice for this scene only (default: tts.voice)')
  .option('--pad-ms <n>', 'pause after the narration ends, in ms')
  .option('--offset-ms <n>', 'delay before the narration starts, in ms')
  .option('--ai <text>', 'hint for the AI steps')
  .option('--zoom <on|off>', 'off: the camera does not zoom in on the actions of this scene; on: removes that option')
  .option('--clear <options>', 'remove these options, comma separated: caption, tts, voice, padMs, offsetMs, ai, zoom')
  .option('--rename <id>', 'new scene id')
  .option('--remove', 'remove the marker (its statements join the scene before it)')
  .option('--dry-run', 'print the resulting spec and write nothing')
  .action(
    (
      demo: string,
      id: string,
      options: {
        narration?: string;
        silent?: boolean;
        caption?: string;
        tts?: string;
        voice?: string;
        padMs?: string;
        offsetMs?: string;
        ai?: string;
        zoom?: string;
        clear?: string;
        rename?: string;
        remove?: boolean;
        dryRun?: boolean;
      },
    ) => {
      if (options.remove === true) {
        const result = removeDemoScene(demo, id, { dryRun: options.dryRun });
        setResult(result);
        console.log(options.dryRun ? result.text : `${demo}: removed the marker of scene ${id}`);
        return;
      }
      const change = sceneChangeFromFlags(options);
      const result = editDemoScene(demo, id, change, { dryRun: options.dryRun });
      setResult(result);
      console.log(options.dryRun ? result.text : `${demo}: ${result.statement}`);
    },
  );

program
  .command('ui')
  .description('start the local web interface on http://127.0.0.1:<port>/ (Ctrl-C stops it)')
  .option('--port <n>', 'port to listen on', '4321')
  .action(async (options: { port: string }) => {
    const port = Number(options.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be a number from 0 to 65535');
    const ui = createUiServer({
      root: process.cwd(),
      cliPath: path.resolve(__dirname, '..', 'bin', 'pdg.js'),
      staticDir: path.resolve(__dirname, '..', 'ui', 'dist'),
    });
    const actual = await ui.listen(port);
    console.log(`pdg ui: http://127.0.0.1:${actual}/  (Ctrl-C stops it)`);
    await new Promise<void>((resolve) => {
      process.once('SIGINT', resolve);
      process.once('SIGTERM', resolve);
    });
    await ui.close();
  });

program
  .command('capabilities')
  .description('list what pdg can do: commands, options, stages and error codes (--json for an agent)')
  .option('--json', 'print it as JSON')
  .action((opts: { json?: boolean }) => {
    const info = capabilities(program);
    setResult(info);
    console.log(opts.json === true ? JSON.stringify(info, null, 2) : formatCapabilities(info));
  });

program
  .command('doctor')
  .description('check the environment')
  .option('--json', 'print the checks as JSON ({ ok, checks: [{ id, name, ok, required, detail }] })')
  .action(async (opts: { json?: boolean }) => {
    // the settings of pdg.config.json, so that the checks use your browser and speech server
    let config;
    try {
      config = loadConfig();
    } catch (e) {
      if (opts.json !== true) console.log(`! pdg.config.json: ${(e as Error).message.split('\n')[0]} (checking with the defaults)`);
      config = resolveConfig({});
    }
    const checks = [...runChecks(config.browser.channel), await checkTts(config.tts.baseURL)];
    const ok = doctorExitCode(checks) === 0;
    setResult({ ok, checks });
    console.log(opts.json === true ? JSON.stringify({ ok, checks }, null, 2) : formatChecks(checks));
    process.exitCode = doctorExitCode(checks);
  });

program
  .command('setup')
  .description("install the Chromium that Playwright records with (not needed when Google Chrome or Microsoft Edge is installed)")
  .option('--with-deps', 'also install the system libraries Chromium needs (Linux, asks for sudo)')
  .action((opts: { withDeps?: boolean }) => {
    const args = ['playwright', 'install', ...(opts.withDeps === true ? ['--with-deps'] : []), 'chromium'];
    console.log(`npx ${args.join(' ')}`);
    const status = spawnSync('npx', args, { stdio: 'inherit' }).status ?? 1;
    if (status !== 0) {
      throw new Error(
        `installing Chromium failed (exit ${status}); behind a proxy set HTTPS_PROXY, or install Google Chrome or Microsoft Edge instead (browser.channel "auto" finds them)`,
      );
    }
    console.log('done; check with "pdg doctor"');
  });

program
  .command('llm-check')
  .description('ask the configured language model a tiny JSON question and report latency, tokens per second and JSON mode')
  .option('--role <role>', 'narration or implementer', 'narration')
  .option('--prompt <text>', 'your own question (the answer must be a JSON object with reply and words)')
  .option('--image <file>', 'send this image (png, jpg or webp) with the question; use with --role vision')
  .option('--demo <name>', 'use the settings of this demo (demo.config.json)')
  .option('--tools', 'instead: send ten typical chat requests with the chat tools and report how many the model answers with the right tool call')
  .option('--thinking <mode>', 'with --tools: on, off, or config (as configured)', 'config')
  .option('--runs <n>', 'with --tools: how often to send each request', '1')
  .option('--case <ids>', 'with --tools: only these requests, comma separated')
  .action(
    async (options: {
      role: string;
      prompt?: string;
      image?: string;
      demo?: string;
      tools?: boolean;
      thinking: string;
      runs: string;
      case?: string;
    }) => {
      if (options.role !== 'narration' && options.role !== 'implementer' && options.role !== 'vision') {
        throw new Error('--role must be narration, implementer or vision');
      }
      const root = process.cwd();
      if (options.tools === true) {
        if (!['on', 'off', 'config'].includes(options.thinking)) throw new Error('--thinking must be on, off or config');
        const runs = Number(options.runs);
        if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive whole number');
        const outcome = await toolCheck({
          root,
          config: loadConfig(root, options.demo),
          role: options.role,
          thinking: options.thinking as Thinking,
          runs,
          cases: options.case === undefined ? undefined : options.case.split(',').map((c) => c.trim()),
          log: (line) => console.error(`  ${line}`),
        });
        setResult(outcome);
        console.log(formatToolCheck(outcome));
        return;
      }
      const result = await llmCheck({
        config: loadConfig(root, options.demo),
        role: options.role,
        prompt: options.prompt,
        imagePath: options.image,
      });
      console.log(formatLlmCheck(result));
    },
  );

program
  .command('observe <demo>')
  .description('run the test fast and capture screenshots and page text at every scene boundary (input for the AI steps)')
  .action((demo: string) => {
    console.log(formatObserveSummary(observeStage(demo)));
  });

// commander throws instead of exiting, so that a wrong command line also reaches PDG_RESULT (code usage)
const overrideExit = (cmd: Command): void => {
  cmd.exitOverride();
  cmd.commands.forEach(overrideExit);
};
overrideExit(program);

program
  .parseAsync(process.argv)
  .then(() => writeResultFile(null))
  .catch((e: Error & { code?: string; exitCode?: number }) => {
    if (typeof e.code === 'string' && e.code.startsWith('commander.')) {
      // commander has printed the help or the error already
      if (e.exitCode === 0) {
        writeResultFile(null);
        process.exit(0);
      }
      writeResultFile(e);
      process.exit(e.exitCode ?? 1);
    }
    writeResultFile(e);
    console.error(e.message);
    process.exit(1);
  });
