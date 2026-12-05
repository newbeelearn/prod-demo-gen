import * as fs from 'node:fs';
import * as path from 'node:path';
import { CONFIG_FILE, DEMO_CONFIG_FILE } from '../config-loader';

export interface ProjectChange {
  kind: 'spec' | 'config';
  demo: string | null;
}

export function classifyChange(relativeToDemos: string | null, rootFile: string | null): ProjectChange | null {
  if (rootFile !== null) return rootFile === CONFIG_FILE ? { kind: 'config', demo: null } : null;
  if (relativeToDemos === null) return null;
  const parts = relativeToDemos.split(/[\\/]/);
  if (parts.length !== 2) return null;
  const [demo, file] = parts;
  if (file === `${demo}.spec.ts`) return { kind: 'spec', demo };
  if (file === DEMO_CONFIG_FILE) return { kind: 'config', demo };
  return null;
}

export function watchProject(root: string, onChange: (change: ProjectChange) => void, debounceMs: number = 150): () => void {
  const timers = new Map<string, NodeJS.Timeout>();
  const report = (change: ProjectChange | null): void => {
    if (change === null) return;
    const key = `${change.kind}:${change.demo ?? ''}`;
    clearTimeout(timers.get(key));
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        onChange(change);
      }, debounceMs),
    );
  };
  const watchers: fs.FSWatcher[] = [];
  watchers.push(fs.watch(root, (_event, file) => report(classifyChange(null, file === null ? null : String(file)))));
  const demos = path.join(root, 'demos');
  if (fs.existsSync(demos)) {
    watchers.push(fs.watch(demos, { recursive: true }, (_event, file) => report(classifyChange(file === null ? null : String(file), null))));
  }
  return () => {
    for (const w of watchers) w.close();
    for (const t of timers.values()) clearTimeout(t);
  };
}
