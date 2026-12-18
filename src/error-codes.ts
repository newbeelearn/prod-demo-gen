// A stable code for every failure, with the command that usually comes next: what an agent driving pdg
// acts on, instead of the wording of the message (which may change). PDG_RESULT carries both.

export const ERROR_CODES = {
  'missing-input': 'an earlier stage has not run; run the command in next',
  'test-failed': 'a statement of the spec failed in the browser; result.diagnostics says where and why',
  'settings-invalid': 'pdg.config.json or demo.config.json cannot be read or has an invalid value',
  'speech-server': 'the speech server (tts.baseURL) did not answer; start it, fix tts.baseURL, or run with --mock',
  'model-server': 'the model server (ai.*.baseURL) did not answer',
  'model-answer': 'the model answered, but not with what was asked for (see the message for the hint)',
  'tool-missing': 'ffmpeg, ffprobe or a browser is missing; run pdg doctor',
  usage: 'the command line is wrong (unknown command or option, missing argument)',
  failed: 'any other failure; read the message',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface ErrorInfo {
  code: ErrorCode;
  // the command to run next, when there is an obvious one
  next: string | null;
}

export function classifyError(error: Error): ErrorInfo {
  const message = error.message;
  const commanderCode = (error as { code?: unknown }).code;
  if (typeof commanderCode === 'string' && commanderCode.startsWith('commander.')) return { code: 'usage', next: 'pdg help' };
  if (error.name === 'LlmAnswerError') return { code: 'model-answer', next: null };
  if ((error as { diagnostics?: unknown }).diagnostics !== undefined || /^playwright exited with status/.test(message)) {
    return { code: 'test-failed', next: null };
  }
  const missing = /not found; run "(pdg [^"]+)"/.exec(message);
  if (missing !== null) return { code: 'missing-input', next: missing[1] };
  if (/is no longer read; settings are JSON now/.test(message)) return { code: 'settings-invalid', next: 'pdg config-migrate' };
  if (/invalid settings|cannot read JSON|must contain a JSON object/.test(message)) return { code: 'settings-invalid', next: 'pdg config-show' };
  if (/^TTS request|speech server/i.test(message)) return { code: 'speech-server', next: 'pdg tts-check' };
  if (/^LLM request to /.test(message)) return { code: 'model-server', next: 'pdg llm-check' };
  if (/\b(ffmpeg|ffprobe)\b.*\bENOENT\b|\bENOENT\b.*\b(ffmpeg|ffprobe)\b|browser .* not installed|Executable doesn't exist/i.test(message)) {
    return { code: 'tool-missing', next: 'pdg doctor' };
  }
  return { code: 'failed', next: null };
}
