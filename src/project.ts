import * as path from 'node:path';
import { SCENE_ID_PATTERN } from './schemas/index';

export function assertDemoName(demo: string): void {
  if (!SCENE_ID_PATTERN.test(demo)) {
    throw new Error(`invalid demo name "${demo}" (use kebab-case, e.g. "gsc-insight")`);
  }
}

export function specFile(demo: string, root: string = process.cwd()): string {
  assertDemoName(demo);
  return path.join(root, 'demos', demo, `${demo}.spec.ts`);
}