import { useEffect } from 'preact/hooks';
import { connectWatch, loadPreview, loadUiOptions, startApp, store, useApp } from '../store';
import { AddScenesDialog } from './AddScenesDialog';
import { ChatPanel } from './ChatPanel';
import { CodeView } from './CodeView';
import { Home } from './Home';
import { JobDrawer } from './JobDrawer';
import { NarrateDialog } from './NarrateDialog';
import { SceneEditor } from './SceneEditor';
import { SceneList } from './SceneList';
import { SettingsView } from './SettingsView';
import { TopBar } from './TopBar';
import { VoiceList } from './VoiceList';

// The result of the last job, bottom right; errors stay until closed.
function Toast() {
  const notice = useApp((s) => s.notice);
  useEffect(() => {
    if (notice === null || notice.kind === 'error') return;
    const timer = setTimeout(() => store.setState({ notice: null }), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  if (notice === null) return null;
  return (
    <div class={`toast ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span>{notice.text}</span>
      <button type="button" class="link" onClick={() => store.setState({ notice: null })} aria-label="Close">
        ×
      </button>
    </div>
  );
}

// Loads the preview of the last run when the demo changes or a job ends.
function PreviewLoader() {
  const selected = useApp((s) => s.selected);
  const version = useApp((s) => s.previewVersion);
  useEffect(() => {
    void loadPreview();
  }, [selected, version]);
  return null;
}

function Workspace() {
  const selected = useApp((s) => s.selected);
  const view = useApp((s) => s.view);
  if (view === 'settings') return <SettingsView />;
  if (selected === null) return <Home />;
  return (
    <div class="workspace">
      <SceneList />
      {view === 'code' ? <CodeView /> : <SceneEditor />}
      <ChatPanel />
    </div>
  );
}

export function App() {
  const logOpen = useApp((s) => s.logOpen);
  useEffect(() => {
    loadUiOptions();
    void startApp();
    return connectWatch();
  }, []);
  return (
    <div class={logOpen ? 'app drawer-open' : 'app'}>
      <TopBar />
      <Workspace />
      <JobDrawer />
      <AddScenesDialog />
      <NarrateDialog />
      <Toast />
      <PreviewLoader />
      <VoiceList />
    </div>
  );
}
