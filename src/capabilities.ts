// What pdg can do, as data: every command with its arguments and options, the pipeline stages, the error
// codes and where the result goes. `pdg capabilities --json` prints it for an agent that drives pdg.
import type { Command } from 'commander';
import { ERROR_CODES } from './error-codes';
import { STAGE_NAMES } from './pipeline/orchestrator';
import { RESULT_ENV } from './result-file';

export interface CommandInfo {
  name: string;
  description: string;
  arguments: { name: string; required: boolean; variadic: boolean }[];
  options: { flags: string; description: string; default?: unknown }[];
  subcommands?: CommandInfo[];
}

export interface Capabilities {
  name: string;
  version: string;
  commands: CommandInfo[];
  stages: readonly string[];
  errorCodes: Record<string, string>;
  result: { env: string; shape: string };
}

function commandInfo(cmd: Command): CommandInfo {
  const info: CommandInfo = {
    name: cmd.name(),
    description: cmd.description(),
    arguments: cmd.registeredArguments.map((a) => ({ name: a.name(), required: a.required, variadic: a.variadic })),
    options: cmd.options
      .filter((o) => o.long !== '--help' && o.long !== '--version')
      .map((o) => ({ flags: o.flags, description: o.description, ...(o.defaultValue !== undefined ? { default: o.defaultValue } : {}) })),
  };
  if (cmd.commands.length > 0) info.subcommands = cmd.commands.map(commandInfo);
  return info;
}

export function capabilities(program: Command): Capabilities {
  return {
    name: program.name(),
    version: program.version() ?? '0.0.0',
    commands: program.commands.map(commandInfo).sort((a, b) => a.name.localeCompare(b.name)),
    stages: STAGE_NAMES,
    errorCodes: { ...ERROR_CODES },
    result: {
      env: RESULT_ENV,
      shape: '{ ok: true, result } or { ok: false, error, code, next, result? } (result.diagnostics after a failed test)',
    },
  };
}

export function formatCapabilities(c: Capabilities): string {
  const width = Math.max(...c.commands.map((cmd) => cmd.name.length)) + 2;
  return [
    `${c.name} ${c.version}`,
    ...c.commands.map((cmd) => `  ${cmd.name.padEnd(width)}${cmd.description}`),
    `stages: ${c.stages.join(' -> ')}`,
    `error codes: ${Object.keys(c.errorCodes).join(', ')}`,
  ].join('\n');
}
