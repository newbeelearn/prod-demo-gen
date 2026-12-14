import { api } from './api';
import { chatKey, deleteChat, readChat, writeChat } from './lib/chat-db';
import { chatExport, describeCall, exportFileName, parseChatExport, type ChatEnd, type ChatMessage, type PendingCall } from './lib/chat';
import { EMPTY_CHAT, showError, showInfo, store, type ChatView } from './store';

// The actions of the chat panel. The history of each demo is kept in IndexedDB and sent whole with every request.

const OPTIONS_KEY = 'pdg-chat-options';
const MAX_LINES = 200;

const get = store.getState;

let rootPromise: Promise<string> | null = null;
function projectRoot(): Promise<string> {
  rootPromise ??= api.health().then((h) => h.root);
  return rootPromise;
}

function setChat(demo: string, change: Partial<ChatView>): void {
  const chat = get().chat;
  if (chat.demo === demo) store.setState({ chat: { ...chat, ...change } });
}

async function save(demo: string, messages: ChatMessage[], pending: PendingCall[]): Promise<void> {
  try {
    await writeChat({ key: chatKey(await projectRoot(), demo), demo, messages, pending, updatedAt: new Date().toISOString() });
  } catch (e) {
    showError(`the chat could not be saved in the browser: ${(e as Error).message}`);
  }
}

export function loadChatOptions(): void {
  try {
    const o = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as { open?: boolean; thinking?: boolean; headed?: boolean };
    store.setState({ chatOpen: o.open !== false, chatThinking: o.thinking === true, chatHeaded: o.headed === true });
  } catch {
    // keep the defaults
  }
}

export function setChatOption(change: { chatOpen?: boolean; chatThinking?: boolean; chatHeaded?: boolean }): void {
  store.setState(change);
  const s = get();
  localStorage.setItem(OPTIONS_KEY, JSON.stringify({ open: s.chatOpen, thinking: s.chatThinking, headed: s.chatHeaded }));
}

export async function loadChat(demo: string | null): Promise<void> {
  if (get().chat.demo === demo && demo !== null) return;
  store.setState({ chat: { ...EMPTY_CHAT, demo } });
  if (demo === null) return;
  try {
    const record = await readChat(chatKey(await projectRoot(), demo));
    if (record !== null) setChat(demo, { messages: record.messages, pending: record.pending });
  } catch (e) {
    setChat(demo, { error: `the saved chat could not be read: ${(e as Error).message}` });
  }
}

async function turn(demo: string, history: ChatMessage[], decisions?: Record<string, boolean>): Promise<void> {
  const messages = [...history];
  setChat(demo, { messages: [...messages], pending: [], decisions: {}, busy: true, tool: null, lines: [], error: null });
  await save(demo, messages, []);
  let end: ChatEnd | null = null;
  try {
    await api.chat(
      { demo, messages, decisions, thinking: get().chatThinking ? 'on' : 'off', headed: get().chatHeaded },
      (event) => {
        const data = JSON.parse(event.data) as Record<string, any>;
        if (event.event === 'message') {
          const message = data.message as ChatMessage;
          messages.push(message);
          setChat(demo, { messages: [...messages], ...(message.role === 'tool' ? { tool: null, lines: [] } : {}) });
          void save(demo, messages, []);
        } else if (event.event === 'tool') {
          const call = messages.flatMap((m) => (m.role === 'assistant' ? (m.tool_calls ?? []) : [])).find((c) => c.id === data.id);
          setChat(demo, { tool: call === undefined ? String(data.name) : describeCall({ name: call.function.name, arguments: call.function.arguments }), lines: [] });
        } else if (event.event === 'log') {
          const chat = get().chat;
          if (chat.demo === demo) setChat(demo, { lines: [...chat.lines, String(data.line)].slice(-MAX_LINES) });
        } else if (event.event === 'end') {
          end = data as ChatEnd;
        }
      },
    );
  } catch (e) {
    setChat(demo, { error: (e as Error).message });
  }
  const finished = end as ChatEnd | null;
  const pending = finished?.state === 'needs-approval' ? finished.pending : [];
  setChat(demo, {
    busy: false,
    tool: null,
    pending,
    ...(finished?.state === 'failed' ? { error: finished.error ?? 'the chat failed' } : {}),
    ...(finished === null && get().chat.error === null ? { error: 'the answer ended early; the server may have stopped' } : {}),
  });
  if (finished?.state === 'cancelled') showInfo('the chat was stopped');
  await save(demo, messages, pending);
}

export async function sendChat(text: string): Promise<void> {
  const chat = get().chat;
  const content = text.trim();
  if (chat.demo === null || chat.busy || content === '') return;
  // a message sent while actions wait for approval declines them (the server answers them as "not run")
  await turn(chat.demo, [...chat.messages, { role: 'user', content }]);
}

export async function decide(id: string, approve: boolean): Promise<void> {
  const chat = get().chat;
  if (chat.demo === null || chat.busy) return;
  const decisions = { ...chat.decisions, [id]: approve };
  if (chat.pending.some((p) => decisions[p.id] === undefined)) {
    setChat(chat.demo, { decisions });
    return;
  }
  await turn(chat.demo, chat.messages, decisions);
}

export async function cancelChat(): Promise<void> {
  try {
    await api.cancelChat();
  } catch (e) {
    showError(e);
  }
}

export async function clearChat(): Promise<void> {
  const demo = get().chat.demo;
  if (demo === null || get().chat.busy) return;
  try {
    await deleteChat(chatKey(await projectRoot(), demo));
  } catch (e) {
    showError(e);
  }
  setChat(demo, { ...EMPTY_CHAT, demo });
}

export function exportChat(): void {
  const chat = get().chat;
  if (chat.demo === null) return;
  const blob = new Blob([JSON.stringify(chatExport(chat.demo, chat.messages, chat.pending), null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(chat.demo);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Replaces the chat of the open demo with the one in the file.
export async function importChat(file: File): Promise<void> {
  const demo = get().chat.demo;
  if (demo === null || get().chat.busy) return;
  try {
    const data = parseChatExport(await file.text());
    setChat(demo, { messages: data.messages, pending: data.pending, decisions: {}, error: null });
    await save(demo, data.messages, data.pending);
    showInfo(data.demo === demo ? 'chat imported' : `chat of ${data.demo} imported into ${demo}`);
  } catch (e) {
    showError(`import: ${(e as Error).message}`);
  }
}
