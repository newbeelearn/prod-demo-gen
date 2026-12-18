import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { writeJson } from '../io';
import { NarrationFileSchema, type Run } from '../schemas/index';
import { SceneCollector } from './collector';
import { createObserveDemo } from './observe-demo';
import { createRecordDemo } from './record-demo';
import type { DemoHandle } from './types';

function offDemo(): DemoHandle {
  return {
    start: async () => {},
    scene: async () => {},
    wait: async () => {},
    end: async () => {},
    focus: async () => {},
    elapsedMs: () => 0,
    finish: async () => {},
  };
}

function collectDemo(run: Run): DemoHandle {
  const collector = new SceneCollector(run.demo);
  return {
    start: async () => {},
    scene: async (id, narration, opts) => {
      collector.add(id, narration, opts);
    },
    wait: async () => {},
    end: async () => {},
    focus: async () => {},
    elapsedMs: () => 0,
    finish: async (passed) => {
      if (!passed) return;
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}

export function createDemo(run: Run | null, page?: Page): DemoHandle {
  if (run === null) return offDemo();
  if (run.mode === 'record') {
    if (page === undefined) throw new Error('pdg: record mode needs a page');
    return createRecordDemo(run, page);
  }
  if (run.mode === 'observe') {
    if (page === undefined) throw new Error('pdg: observe mode needs a page');
    return createObserveDemo(run, page);
  }
  return collectDemo(run);
}
