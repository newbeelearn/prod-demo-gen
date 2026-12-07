import { useEffect } from 'preact/hooks';
import { connectWatch, startApp, store, useApp, setTab, type Tab } from '../store';
import { AiTab } from './AiTab';
import { ChatPanel } from './ChatPanel';
import { JobLog } from './JobLog';
import { RunTab } from './RunTab';
import { ScenesTab } from './ScenesTab';
import { SettingsTab } from './SettingsTab';
import { Sidebar } from './Sidebar';
import { SpecTab } from './SpecTab';
import { VoiceList } from './VoiceList';

const TABS: { id: Tab; label: string }[] = [
  { id: 'scenes', label: 'Scenes' },
  { id: 'spec', label: 'Spec' },
  { id: 'ai', label: 'Record & AI' },
  { id: 'run', label: 'Run & preview' },
  { id: 'settings', label: 'Settings' },
];

function NoticeBar() {
  const notice = useApp((s) => s.notice);
  if (notice === null) return null;
  return (
    <div class={`notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span>{notice.text}</span>
      <button type="button" class="link" onClick={() => store.setState({ notice: null })} aria-label="Close">
        ×
      </button>
    </div>
  );
}

function Main() {
  const selected = useApp((s) => s.selected);
  const tab = useApp((s) => s.tab);
  if (selected === null) {
    return (
      <main class="main empty">
        <p>Choose a demo on the left, or create a new one.</p>
        {tab === 'settings' ? <SettingsTab /> : <button type="button" onClick={() => setTab('settings')}>Settings for all demos</button>}
      </main>
    );
  }
  return (
    <main class="main">
      <nav class="tabs" role="tablist">
        {TABS.map((t) => (
          <button type="button" role="tab" aria-selected={tab === t.id} class={tab === t.id ? 'tab active' : 'tab'} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <section class="tab-body">
        {tab === 'scenes' && <ScenesTab />}
        {tab === 'spec' && <SpecTab />}
        {tab === 'ai' && <AiTab />}
        {tab === 'run' && <RunTab />}
        {tab === 'settings' && <SettingsTab />}
      </section>
    </main>
  );
}

export function App() {
  useEffect(() => {
    void startApp();
    return connectWatch();
  }, []);
  return (
    <div class="app">
      <header class="topbar">
        <strong>pdg</strong>
        <NoticeBar />
      </header>
      <Sidebar />
      <Main />
      <ChatPanel />
      <JobLog />
      <VoiceList />
    </div>
  );
}
