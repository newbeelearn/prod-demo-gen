// The chat messages and their text helpers (pure, tested in tests/ui-lib.test.ts).
// The message shapes are those of POST /api/chat (docs/ui.md, "Chat").

export interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: WireToolCall[]; reasoning?: string }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface PendingCall {
  id: string;
  name: string;
  arguments: string;
}

export type ChatEndState = 'done' | 'needs-approval' | 'cancelled' | 'failed';

export interface ChatEnd {
  state: ChatEndState;
  pending: PendingCall[];
  error: string | null;
}

export interface SseEvent {
  event: string;
  data: string;
}

// Splits a server-sent event stream into whole events; `rest` is the incomplete end, kept for the next chunk.
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const text = buffer.replace(/\r\n/g, '\n');
  const blocks = text.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: SseEvent[] = [];
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length > 0) events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

function argsOf(call: { arguments: string }): Record<string, unknown> {
  try {
    const value = JSON.parse(call.arguments) as unknown;
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined ? '?' : JSON.stringify(v));

// One line that says what a tool call does, for the chat and the approval card.
export function describeCall(call: { name: string; arguments: string }): string {
  const a = argsOf(call);
  switch (call.name) {
    case 'list_scenes':
      return 'List the scenes';
    case 'show_scene':
      return `Look at scene ${str(a.scene)}`;
    case 'set_narration':
      return `Set the narration of ${str(a.scene)}: "${str(a.narration)}"`;
    case 'rewrite_narration':
      return `Rewrite the narration of ${str(a.scene)}: ${str(a.instruction)}`;
    case 'set_caption':
      return `Set the caption of ${str(a.scene)}: "${str(a.caption)}"`;
    case 'write_caption':
      return `Write a caption for ${str(a.scene)}: ${str(a.instruction)}`;
    case 'set_pause':
      return `Set the pause after ${str(a.scene)} to ${str(a.padMs)} ms`;
    case 'reauthor_scene':
      return `Record scene ${str(a.scene)} again in the browser: ${str(a.goal)}`;
    case 'add_scene':
      return `Record a new scene ${a.after === undefined ? 'at the end' : `after ${str(a.after)}`}: ${str(a.goal)}`;
    case 'remove_scene':
      return `Remove the marker of scene ${str(a.scene)}`;
    case 'run_demo':
      if (a.from !== undefined || a.to !== undefined) {
        return `Run the pipeline${a.from !== undefined ? ` from ${str(a.from)}` : ''}${a.to !== undefined ? ` up to ${str(a.to)}` : ''}${a.draft === true ? ' (quick draft)' : ''}`;
      }
      return a.draft === true ? 'Render a quick draft video' : 'Render the final video';
    case 'pipeline_status':
      return 'Check which stages are out of date';
    case 'set_voice':
      if (a.scene !== undefined) return a.voice === 'default' ? `Use the demo's voice again for scene ${str(a.scene)}` : `Use the voice ${str(a.voice)} for scene ${str(a.scene)}`;
      return a.voice === 'default' ? 'Use the default voice for the whole demo' : `Use the voice ${str(a.voice)} for the whole demo`;
    case 'regenerate_audio':
      return a.scene !== undefined ? `Make the audio again: scene ${str(a.scene)} and every changed scene` : 'Make the audio of the changed scenes again';
    default:
      return `${call.name} ${call.arguments}`;
  }
}

// The tool answer for each call id, to show it under the call.
export function toolResults(messages: ChatMessage[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of messages) if (m.role === 'tool') out.set(m.tool_call_id, m.content);
  return out;
}

export interface ChatExport {
  format: 'pdg-chat';
  version: 1;
  demo: string;
  exportedAt: string;
  messages: ChatMessage[];
  pending: PendingCall[];
}

export function chatExport(demo: string, messages: ChatMessage[], pending: PendingCall[], now: Date = new Date()): ChatExport {
  return { format: 'pdg-chat', version: 1, demo, exportedAt: now.toISOString(), messages, pending };
}

function isMessage(m: unknown): m is ChatMessage {
  if (typeof m !== 'object' || m === null) return false;
  const r = m as Record<string, unknown>;
  if (typeof r.content !== 'string') return false;
  if (r.role === 'user') return true;
  if (r.role === 'tool') return typeof r.tool_call_id === 'string';
  if (r.role !== 'assistant') return false;
  return (
    r.tool_calls === undefined ||
    (Array.isArray(r.tool_calls) &&
      r.tool_calls.every((c) => {
        const call = c as Record<string, any>;
        return typeof call?.id === 'string' && typeof call?.function?.name === 'string' && typeof call?.function?.arguments === 'string';
      }))
  );
}

// Reads an exported chat file; throws with a message for the user when it is not one.
export function parseChatExport(text: string): ChatExport {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('the file is not JSON');
  }
  const r = value as Record<string, unknown>;
  if (typeof r !== 'object' || r === null || r.format !== 'pdg-chat') throw new Error('the file is not a pdg chat export');
  if (r.version !== 1) throw new Error(`unknown chat export version ${String(r.version)}`);
  if (typeof r.demo !== 'string' || !Array.isArray(r.messages) || !r.messages.every(isMessage)) {
    throw new Error('the chat export is damaged: demo or messages are missing or wrong');
  }
  const pending = Array.isArray(r.pending)
    ? (r.pending as PendingCall[]).filter((p) => typeof p?.id === 'string' && typeof p?.name === 'string' && typeof p?.arguments === 'string')
    : [];
  return {
    format: 'pdg-chat',
    version: 1,
    demo: r.demo,
    exportedAt: typeof r.exportedAt === 'string' ? r.exportedAt : '',
    messages: r.messages as ChatMessage[],
    pending,
  };
}

export function exportFileName(demo: string, now: Date = new Date()): string {
  return `${demo}-chat-${now.toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
}
