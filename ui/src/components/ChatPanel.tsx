import { useEffect, useRef, useState } from 'preact/hooks';
import { cancelChat, clearChat, decide, exportChat, importChat, loadChat, loadChatOptions, sendChat, setChatOption } from '../chat';
import { describeCall, toolResults, type ChatMessage } from '../lib/chat';
import { useApp } from '../store';
import { ChatIcon, MoreIcon, PanelRightIcon } from './Icons';
import { useDismiss } from './useDismiss';

// The chat with the model about the open demo (phase 2). The history is kept per demo in the browser.

function ToolCallLine({ name, args, result }: { name: string; args: string; result: string | undefined }) {
  const failed = result !== undefined && (result.startsWith('Error:') || result.startsWith('Not run:') || result.startsWith('Stopped:'));
  return (
    <details class={failed ? 'chat-call failed' : 'chat-call'}>
      <summary>
        {result === undefined ? '… ' : failed ? '✗ ' : '✓ '}
        {describeCall({ name, arguments: args })}
      </summary>
      {result !== undefined && <pre>{result}</pre>}
    </details>
  );
}

function Message({ message, results }: { message: ChatMessage; results: Map<string, string> }) {
  if (message.role === 'tool') return null;
  if (message.role === 'user') return <div class="chat-msg user">{message.content}</div>;
  return (
    <div class="chat-msg assistant">
      {message.reasoning !== undefined && (
        <details class="chat-reasoning">
          <summary>Thinking</summary>
          <pre>{message.reasoning}</pre>
        </details>
      )}
      {message.content.trim() !== '' && <div class="chat-text">{message.content}</div>}
      {(message.tool_calls ?? []).map((c) => (
        <ToolCallLine key={c.id} name={c.function.name} args={c.function.arguments} result={results.get(c.id)} />
      ))}
    </div>
  );
}

function Approval() {
  const pending = useApp((s) => s.chat.pending);
  const decisions = useApp((s) => s.chat.decisions);
  const busy = useApp((s) => s.chat.busy);
  const headed = useApp((s) => s.chatHeaded);
  if (pending.length === 0) return null;
  return (
    <div class="chat-approval" role="group" aria-label="Waiting for your approval">
      <span class="eyebrow">Needs your OK · takes minutes{headed ? ' and opens a browser window' : ''}</span>
      {pending.map((p) => (
        <div class="chat-pending" key={p.id}>
          <span>{describeCall(p)}</span>
          {decisions[p.id] === undefined ? (
            <span class="row">
              <button type="button" class="btn primary small" disabled={busy} onClick={() => void decide(p.id, true)}>
                Run it
              </button>
              <button type="button" class="btn small" disabled={busy} onClick={() => void decide(p.id, false)}>
                Don't
              </button>
            </span>
          ) : (
            <span class="muted">{decisions[p.id] ? 'will run' : 'declined'}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function Working() {
  const busy = useApp((s) => s.chat.busy);
  const tool = useApp((s) => s.chat.tool);
  const lines = useApp((s) => s.chat.lines);
  if (!busy) return null;
  return (
    <div class="chat-working" role="status">
      <span class="row">
        <span style={{ flex: 1 }}>{tool === null ? 'The model is answering…' : `${tool}…`}</span>
        <button type="button" class="btn danger small" onClick={() => void cancelChat()}>
          Stop
        </button>
      </span>
      {lines.length > 0 && <pre>{lines.slice(-6).join('\n')}</pre>}
    </div>
  );
}

export function ChatPanel() {
  const selected = useApp((s) => s.selected);
  const open = useApp((s) => s.chatOpen);
  const thinking = useApp((s) => s.chatThinking);
  const headed = useApp((s) => s.chatHeaded);
  const messages = useApp((s) => s.chat.messages);
  const busy = useApp((s) => s.chat.busy);
  const error = useApp((s) => s.chat.error);
  const pending = useApp((s) => s.chat.pending);
  const decisions = useApp((s) => s.chat.decisions);
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  useDismiss(menuBox, menu, () => setMenu(false));

  useEffect(() => loadChatOptions(), []);
  useEffect(() => {
    void loadChat(selected);
  }, [selected]);
  useEffect(() => {
    const el = list.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy, open, pending.length]);

  const waiting = pending.filter((p) => decisions[p.id] === undefined).length;
  const importInput = (
    <input
      ref={file}
      type="file"
      accept="application/json,.json"
      hidden
      aria-label="Import a chat file"
      onChange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (f !== undefined && (messages.length === 0 || window.confirm('Replace the chat of this demo with the imported one?'))) void importChat(f);
      }}
    />
  );

  if (!open) {
    return (
      <nav class="rail right" aria-label="Assistant">
        <button type="button" class="btn icon ghost" aria-label="Show the assistant" title="Show the assistant" onClick={() => setChatOption({ chatOpen: true })}>
          <PanelRightIcon />
        </button>
        <button
          type="button"
          class="btn icon on"
          style={{ position: 'relative' }}
          aria-label={waiting > 0 ? `Assistant: ${waiting} waiting for your OK` : 'Assistant'}
          title={waiting > 0 ? `${waiting} waiting for your OK` : 'Assistant'}
          onClick={() => setChatOption({ chatOpen: true })}
        >
          <ChatIcon />
          {waiting > 0 && <span class="badge-count">{waiting}</span>}
        </button>
        <span class="rail-label">Assistant</span>
        {importInput}
      </nav>
    );
  }

  const results = toolResults(messages);
  const send = (): void => {
    if (busy || text.trim() === '') return;
    const value = text;
    setText('');
    void sendChat(value);
  };

  return (
    <aside class="chat" aria-label="Assistant">
      <div class="panel-head">
        <h2 style={{ fontSize: 14 }}>Assistant</h2>
        <label class="check" style={{ fontSize: 12 }}>
          <input type="checkbox" checked={thinking} onChange={(e) => setChatOption({ chatThinking: e.currentTarget.checked })} /> Thinking
        </label>
        <label class="check" style={{ fontSize: 12 }}>
          <input type="checkbox" checked={headed} onChange={(e) => setChatOption({ chatHeaded: e.currentTarget.checked })} /> Show browser
        </label>
        <div class="chat-menu" ref={menuBox}>
          <button type="button" class="btn icon small" aria-label="Chat menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <MoreIcon />
          </button>
          {menu && (
            <div class="popover menu" role="menu" aria-label="Chat menu" style={{ minWidth: 180 }}>
              <button
                type="button"
                role="menuitem"
                disabled={messages.length === 0}
                onClick={() => {
                  setMenu(false);
                  exportChat();
                }}
              >
                Export
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={busy}
                onClick={() => {
                  setMenu(false);
                  file.current?.click();
                }}
              >
                Import
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={busy || messages.length === 0}
                onClick={() => {
                  setMenu(false);
                  if (window.confirm('Delete the chat of this demo? The spec stays as it is.')) void clearChat();
                }}
              >
                Clear
              </button>
            </div>
          )}
        </div>
        <button type="button" class="btn icon small ghost" aria-label="Collapse the assistant" title="Collapse the assistant" onClick={() => setChatOption({ chatOpen: false })}>
          <PanelRightIcon />
        </button>
        {importInput}
      </div>
      <div class="chat-list" ref={list}>
        {messages.length === 0 && (
          <p class="muted">
            Ask about the demo or ask for a change, for example "make the caption of the second scene shorter" or "record the export scene again so it
            ends on the download dialog". Recording and rendering wait for your OK.
          </p>
        )}
        {messages.map((m, i) => (
          <Message key={i} message={m} results={results} />
        ))}
        <Approval />
        <Working />
        {error !== null && (
          <div class="chat-error" role="alert">
            {error}
          </div>
        )}
      </div>
      <form
        class="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          aria-label="Message"
          rows={2}
          value={text}
          placeholder={pending.length > 0 ? 'Or write instead (declines the waiting action)' : 'Ask about this demo, or describe a change'}
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="submit" class="btn primary" disabled={busy || text.trim() === ''}>
          Send
        </button>
      </form>
    </aside>
  );
}
