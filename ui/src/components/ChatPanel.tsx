import { useState } from 'preact/hooks';

// Reserved for the phase 2 chat with the model.
export function ChatPanel() {
  const [open, setOpen] = useState(false);
  return (
    <aside class={open ? 'chat open' : 'chat'} aria-label="Chat">
      <button type="button" class="link" onClick={() => setOpen(!open)}>
        {open ? 'Hide chat »' : '« Chat'}
      </button>
      {open && <p class="muted">The chat with the model comes in phase 2. Everything it does will go through the same actions as the buttons in the middle.</p>}
    </aside>
  );
}
