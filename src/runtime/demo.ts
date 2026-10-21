import * as path from 'node:path';
import { writeJson } from '../io';
import { NarrationFileSchema, type Run } from '../schemas/index';
import { SceneCollector } from './collector';
import type { DemoHandle } from './types';

function offDemo(): DemoHandle {
  return {
    scene: async () => {},
    wait: async () => {},
    end: async () => {},
    finish: async () => {},
  };
}

function collectDemo(run: Run): DemoHandle {
  const collector = new SceneCollector(run.demo);
  return {
    scene: async (id, narration, opts) => {
      collector.add(id, narration, opts);
    },
    wait: async () => {},
    end: async () => {},
    finish: async (passed) => {
      if (!passed) return;
      writeJson(path.join(run.outDir, 'narration.json'), NarrationFileSchema, collector.toFile());
    },
  };
}

export function createDemo(run: Run | null): DemoHandle {
  if (run === null) return offDemo();
  if (run.mode === 'record') {
    throw new Error('pdg: record mode is not implemented yet (epic E3)');
  }
  return collectDemo(run);
}