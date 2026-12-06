import { useEffect, useRef, useState } from 'preact/hooks';
import { cancelChat, clearChat, decide, exportChat, importChat, loadChat, loadChatOptions, sendChat, setChatOption } from '../chat';
import { describeCall, toolResults, type ChatMessage } from '../lib/chat';
import { useApp } from '../store';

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
      <div>
        <strong>Run this?</strong> <span class="muted">It takes minutes{headed ? ' and opens a browser window' : ''}.</span>
      </div>
      {pending.map((p) => (
        <div class="chat-pending" key={p.id}>
          <span>{describeCall(p)}</span>
          {decisions[p.id] === undefined ? (
            <span class="row">
              <button type="button" class="small" disabled={busy} onClick={() => void decide(p.id, true)}>
                Run it
              </button>
              <button type="button" class="small danger" disabled={busy} onClick={() => void decide(p.id, false)}>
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
      <span class="running">
        {tool === null ? 'The model is answering…' : `${tool}…`}
        <button type="button" class="danger small" onClick={() => void cancelChat()}>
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
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => loadChatOptions(), []);
  useEffect(() => {
    void loadChat(selected);
  }, [selected]);
  useEffect(() => {
    const el = list.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy, open, pending.length]);

  if (!open) {
    return (
      <aside class="chat" aria-label="Chat">
        <button type="button" class="link" onClick={() => setChatOption({ chatOpen: true })}>
          « Chat
        </button>
      </aside>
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
    <aside class="chat open" aria-label="Chat">
      <div class="chat-head">
        <strong>Chat{selected !== null ? `: ${selected}` : ''}</strong>
        <button type="button" class="link" onClick={() => setChatOption({ chatOpen: false })}>
          Hide »
        </button>
      </div>
      {selected === null ? (
        <p class="muted">Choose a demo to chat about it.</p>
      ) : (
        <>
          <div class="chat-options">
            <label>
              <input type="checkbox" checked={thinking} onChange={(e) => setChatOption({ chatThinking: e.currentTarget.checked })} /> Thinking
            </label>
            <label>
              <input type="checkbox" checked={headed} onChange={(e) => setChatOption({ chatHeaded: e.currentTarget.checked })} /> Show browser
            </label>
            <span class="spacer" />
            <button type="button" class="link" disabled={messages.length === 0} onClick={() => exportChat()}>
              Export
            </button>
            <button type="button" class="link" disabled={busy} onClick={() => file.current?.click()}>
              Import
            </button>
            <button
              type="button"
              class="link"
              disabled={busy || messages.length === 0}
              onClick={() => {
                if (window.confirm('Delete the chat of this demo? The spec stays as it is.')) void clearChat();
              }}
            >
              Clear
            </button>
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
          </div>
          <div class="chat-list" ref={list}>
            {messages.length === 0 && (
              <p class="muted">
                Ask about the demo or ask for a change, for example "make the caption of the second scene shorter" or "record the export scene again so
                it ends on the download dialog". Recording and rendering wait for your approval.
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
              rows={3}
              value={text}
              placeholder={pending.length > 0 ? 'Or write instead (declines the waiting action)' : 'Message (Enter sends, Shift+Enter for a new line)'}
              onInput={(e) => setText(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <button type="submit" disabled={busy || text.trim() === ''}>
              Send
            </button>
          </form>
        </>
      )}
    </aside>
  );
}
