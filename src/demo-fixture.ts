import { test as base, expect } from '@playwright/test';
import { loadRun } from './runtime/run-file';
import { createDemo } from './runtime/demo';
import { captureFailure } from './runtime/failure';
import type { DemoHandle } from './runtime/types';

export const test = base.extend<{ demo: DemoHandle }>({
  demo: async ({ page }, use, testInfo) => {
    const run = loadRun();
    const demo = createDemo(run, page);
    // the scene that is running, for the failure report
    let scene: string | null = null;
    const tracked: DemoHandle = {
      ...demo,
      scene: async (id, narration, opts) => {
        scene = id;
        await demo.scene(id, narration, opts);
      },
    };
    await demo.start();
    await use(tracked);
    const passed = testInfo.status === 'passed';
    if (!passed && run !== null) {
      await captureFailure(page, {
        mode: run.mode,
        outDir: run.outDir,
        scene,
        specFile: testInfo.file,
        error: testInfo.errors[0],
      }).catch(() => undefined);
    }
    await demo.finish(passed);
  },
});

export { expect };
export type { Demo, SceneOptions } from './runtime/types';
