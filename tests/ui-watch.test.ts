import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { classifyChange, watchProject, type ProjectChange } from '../src/ui/watch';

describe('classifyChange', () => {
  it('knows specs and config files and ignores the rest', () => {
    expect(classifyChange('my-demo/my-demo.spec.ts', null)).toEqual({ kind: 'spec', demo: 'my-demo' });
    expect(classifyChange('my-demo/demo.config.json', null)).toEqual({ kind: 'config', demo: 'my-demo' });
    expect(classifyChange(null, 'pdg.config.json')).toEqual({ kind: 'config', demo: null });
    expect(classifyChange('my-demo/notes.txt', null)).toBeNull();
    expect(classifyChange('my-demo', null)).toBeNull();
    expect(classifyChange(null, 'package.json')).toBeNull();
  });
});

describe('watchProject', () => {
  it('reports a changed spec once', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-watch-'));
    fs.mkdirSync(path.join(root, 'demos', 'demo-a'), { recursive: true });
    const changes: ProjectChange[] = [];
    const stop = watchProject(root, (c) => changes.push(c), 50);
    try {
      await new Promise((r) => setTimeout(r, 100));
      fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'a');
      fs.writeFileSync(path.join(root, 'demos', 'demo-a', 'demo-a.spec.ts'), 'b');
      await new Promise((r) => setTimeout(r, 400));
      expect(changes).toEqual([{ kind: 'spec', demo: 'demo-a' }]);
    } finally {
      stop();
    }
  });
});
