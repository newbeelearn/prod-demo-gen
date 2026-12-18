import { useEffect, useReducer, useRef } from 'preact/hooks';
import { createStore } from 'zustand/vanilla';
import { api, type DemoDetail, type DemoSummary, type JobInfo, type Placement, type PreviewData } from './api';
import { failureOf } from './lib/failure';
import type { ChatMessage, PendingCall } from './lib/chat';

// What the middle of the screen shows: the scene editor, the spec as text, or the settings.
export type View = 'scenes' | 'code' | 'settings';

export type Theme = 'light' | 'dark';

// The Add scenes dialog: author (the model operates the page) or codegen (record by hand), and where the steps go.
export interface AddScenesRequest {
  mode: 'ai' | 'record';
  placement: Placement;
  goals: string;
}

export interface Notice {
  kind: 'error' | 'info';
  text: string;
}

export interface ChatView {
  demo: string | null;
  messages: ChatMessage[];
  pending: PendingCall[];
  decisions: Record<string, boolean>;
  busy: boolean;
  // what the running tool call does, and the output of its job
  tool: string | null;
  lines: string[];
  error: string | null;
}

export const EMPTY_CHAT: ChatView = { demo: null, messages: [], pending: [], decisions: {}, busy: false, tool: null, lines: [], error: null };

export interface AppState {
  demos: DemoSummary[];
  selected: string | null;
  detail: DemoDetail | null;
  view: View;
  selectedScene: string | null;
  sceneListOpen: boolean;
  theme: Theme;
  addScenes: AddScenesRequest | null;
  narrateOpen: boolean;
  preview: PreviewData | null | undefined;
  current: JobInfo | null;
  jobs: JobInfo[];
  viewedJob: string | null;
  jobLines: string[];
  logOpen: boolean;
  notice: Notice | null;
  specChangedOnDisk: boolean;
  specDirty: boolean;
  previewVersion: number;
  configVersion: number;
  chat: ChatView;
  chatOpen: boolean;
  chatThinking: boolean;
  chatHeaded: boolean;
}

export const store = createStore<AppState>(() => ({
  demos: [],
  selected: null,
  detail: null,
  view: 'scenes',
  selectedScene: null,
  sceneListOpen: true,
  theme: 'light',
  addScenes: null,
  narrateOpen: false,
  preview: undefined,
  current: null,
  jobs: [],
  viewedJob: null,
  jobLines: [],
  logOpen: false,
  notice: null,
  specChangedOnDisk: false,
  specDirty: false,
  previewVersion: 0,
  configVersion: 0,
  chat: EMPTY_CHAT,
  chatOpen: true,
  chatThinking: false,
  chatHeaded: false,
}));

// Re-renders the component only when the selected value changes (compared with Object.is).
export function useApp<T>(selector: (state: AppState) => T): T {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const value = selector(store.getState());
  const latest = useRef({ selector, value });
  latest.current = { selector, value };
  useEffect(
    () =>
      store.subscribe((state) => {
        if (!Object.is(latest.current.selector(state), latest.current.value)) rerender(0);
      }),
    [],
  );
  return value;
}

const set = store.setState;
const get = store.getState;

export function showError(e: unknown): void {
  set({ notice: { kind: 'error', text: e instanceof Error ? e.message : String(e) } });
}

export function showInfo(text: string): void {
  set({ notice: { kind: 'info', text } });
}

export async function loadDemos(): Promise<void> {
  try {
    set({ demos: await api.demos() });
  } catch (e) {
    showError(e);
  }
}

export async function reloadDetail(): Promise<void> {
  const demo = get().selected;
  if (demo === null) return;
  try {
    const detail = await api.demo(demo);
    if (get().selected === demo) set({ detail, specChangedOnDisk: false });
  } catch (e) {
    set({ detail: null });
    showError(e);
  }
}

export async function selectDemo(demo: string | null): Promise<void> {
  set({ selected: demo, detail: null, selectedScene: null, preview: undefined, view: 'scenes', specChangedOnDisk: false, specDirty: false, notice: null });
  if (demo !== null) {
    window.location.hash = `#/${demo}`;
    await reloadDetail();
  } else {
    window.location.hash = '';
  }
}

export function setView(view: View): void {
  set({ view });
}

export function selectScene(id: string): void {
  set({ selectedScene: id, view: 'scenes' });
}

export function openAddScenes(request: Partial<AddScenesRequest> = {}): void {
  set({ addScenes: { mode: 'ai', placement: { kind: 'append' }, goals: '', ...request } });
}

export function closeAddScenes(): void {
  set({ addScenes: null });
}

export function setNarrateOpen(open: boolean): void {
  set({ narrateOpen: open });
}

// The preview of the last run (audio clips, timeline, lint warnings, video), shared by the scene list and the editor.
export async function loadPreview(): Promise<void> {
  const demo = get().selected;
  if (demo === null) return;
  try {
    const { preview } = await api.preview(demo);
    if (get().selected === demo) set({ preview });
  } catch {
    if (get().selected === demo) set({ preview: null });
  }
}

// Interface options kept in this browser: the theme and whether the scene list is open.
const UI_OPTIONS_KEY = 'pdg-ui-options';

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export function loadUiOptions(): void {
  try {
    const o = JSON.parse(localStorage.getItem(UI_OPTIONS_KEY) ?? '{}') as { theme?: string; sceneListOpen?: boolean };
    set({ theme: o.theme === 'dark' ? 'dark' : 'light', sceneListOpen: o.sceneListOpen !== false });
  } catch {
    // keep the defaults
  }
  applyTheme(get().theme);
}

export function setUiOption(change: { theme?: Theme; sceneListOpen?: boolean }): void {
  set(change);
  const s = get();
  applyTheme(s.theme);
  localStorage.setItem(UI_OPTIONS_KEY, JSON.stringify({ theme: s.theme, sceneListOpen: s.sceneListOpen }));
}

export function setDetail(detail: DemoDetail): void {
  set({ detail, specChangedOnDisk: false });
}

export function setSpecDirty(dirty: boolean): void {
  if (get().specDirty !== dirty) set({ specDirty: dirty });
}

async function specChangedOnDisk(demo: string): Promise<void> {
  try {
    const fresh = await api.demo(demo);
    if (get().selected !== demo || fresh.fileHash === get().detail?.fileHash) return;
    if (get().specDirty) set({ specChangedOnDisk: true });
    else set({ detail: fresh });
  } catch (e) {
    showError(e);
  }
}

let jobSource: EventSource | null = null;

export function viewJob(id: string, open = true): void {
  jobSource?.close();
  set({ viewedJob: id, jobLines: [], ...(open ? { logOpen: true } : {}) });
  const source = new EventSource(`/api/jobs/${encodeURIComponent(id)}/events`);
  jobSource = source;
  source.addEventListener('line', (event) => {
    if (get().viewedJob !== id) return;
    const lines = [...get().jobLines, JSON.parse((event as MessageEvent).data) as string];
    set({ jobLines: lines.length > 5000 ? lines.slice(-5000) : lines });
  });
  source.addEventListener('end', () => source.close());
  source.onerror = () => source.close();
}

export async function refreshJobs(): Promise<void> {
  try {
    const { current, jobs } = await api.jobs();
    set({ current, jobs });
  } catch (e) {
    showError(e);
  }
}

export async function startJob(command: string, options: Record<string, unknown>): Promise<JobInfo | null> {
  try {
    const job = await api.startJob(command, options);
    set({ current: job, notice: null });
    viewJob(job.id);
    await refreshJobs();
    return job;
  } catch (e) {
    showError(e);
    return null;
  }
}

export async function cancelJob(id: string): Promise<void> {
  try {
    await api.cancelJob(id);
  } catch (e) {
    showError(e);
  }
}

export function toggleLog(open?: boolean): void {
  set({ logOpen: open ?? !get().logOpen });
}

async function jobEnded(job: JobInfo): Promise<void> {
  await refreshJobs();
  if (job.command === 'new' && job.state === 'done') {
    await loadDemos();
    await selectDemo(job.demo);
    return;
  }
  if (job.demo !== null && job.demo === get().selected) {
    await reloadDetail();
    set({ previewVersion: get().previewVersion + 1 });
  }
  await loadDemos();
  if (job.state === 'failed') {
    // with a failure report the details are in the Jobs drawer; the message keeps the first line
    const failure = failureOf(job);
    const error = job.error === null ? `exit code ${job.exitCode}` : failure === null ? job.error : `${job.error.split('\n')[0]} (details in Jobs)`;
    showError(`${job.command} failed: ${error}`);
  }
  else if (job.state === 'done') showInfo(`${job.command} finished`);
}

export function connectWatch(): () => void {
  const source = new EventSource('/api/watch');
  source.addEventListener('change', (event) => {
    const change = JSON.parse((event as MessageEvent).data) as { kind: 'spec' | 'config'; demo: string | null };
    if (change.kind === 'config') {
      set({ configVersion: get().configVersion + 1 });
      return;
    }
    void loadDemos();
    if (change.demo !== null && change.demo === get().selected) void specChangedOnDisk(change.demo);
  });
  source.addEventListener('job', (event) => {
    const job = JSON.parse((event as MessageEvent).data) as JobInfo;
    if (job.state === 'running') set({ current: job });
    else {
      if (get().current?.id === job.id) set({ current: null });
      void jobEnded(job);
    }
  });
  return () => source.close();
}

export async function startApp(): Promise<void> {
  await Promise.all([loadDemos(), refreshJobs()]);
  const fromHash = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  const demos = get().demos;
  const first = demos.find((d) => d.name === fromHash) ?? null;
  if (first !== null) await selectDemo(first.name);
  const current = get().current;
  if (current !== null) viewJob(current.id, false);
}
