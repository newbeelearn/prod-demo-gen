import { test as base, expect } from '@playwright/test';
import { loadRun } from './runtime/run-file';
import { createDemo } from './runtime/demo';
import type { DemoHandle } from './runtime/types';

export const test = base.extend<{ demo: DemoHandle }>({
  demo: async ({}, use, testInfo) => {
    const demo = createDemo(loadRun());
    await use(demo);
    await demo.finish(testInfo.status === 'passed');
  },
});

export { expect };
export type { Demo, SceneOptions } from './runtime/types';