import * as fs from 'node:fs';
import * as path from 'node:path';
import { assertDemoName } from './project';

export function specTemplate(name: string, url: string): string {
  return [
    "import { test, expect } from '../../src/demo-fixture';",
    '',
    '// Paste the codegen statements between the scene markers and do not edit them.',
    `test('${name}', async ({ page, demo }) => {`,
    `  await page.goto(${JSON.stringify(url)});`,
    "  await demo.scene('intro', 'TODO: say what this demo shows.');",
    '  // ...codegen lines for the first part...',
    "  await demo.scene('step-one', 'TODO: describe the first step.');",
    '  // ...codegen lines for the first step...',
    '  await demo.end();',
    '});',
    '',
  ].join('\n');
}

export const DEMO_CONFIG_TEMPLATE = [
  "import { defineConfig } from '../../src/schemas/index';",
  '',
  '// Settings for this demo only. Anything omitted comes from pdg.config.ts.',
  'export default defineConfig({});',
  '',
].join('\n');

export function scaffoldDemo(name: string, url: string, root: string = process.cwd()): string[] {
  assertDemoName(name);
  const dir = path.join(root, 'demos', name);
  if (fs.existsSync(dir)) throw new Error(`demos/${name} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  const spec = path.join(dir, `${name}.spec.ts`);
  const config = path.join(dir, 'demo.config.ts');
  fs.writeFileSync(spec, specTemplate(name, url));
  fs.writeFileSync(config, DEMO_CONFIG_TEMPLATE);
  return [spec, config];
}
