import * as fs from 'node:fs';
import * as path from 'node:path';
import type { z } from 'zod';

export const BUILD_ROOT = '.build';

export function buildDir(demo: string, root: string = process.cwd()): string {
  return path.join(root, BUILD_ROOT, demo);
}

// The videos in other shapes, the GIF, the poster and the review sheet of a demo.
export function outputsDir(demo: string, root: string = process.cwd()): string {
  return path.join(buildDir(demo, root), 'outputs');
}

// The recording (video, timeline, captions, narration track) of a format recorded on its own.
export function takeDir(demo: string, format: string, root: string = process.cwd()): string {
  return path.join(buildDir(demo, root), 'takes', format);
}

function formatIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}

export function readJson<T>(file: string, schema: z.ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: cannot read JSON (${(e as Error).message})`);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(`${file}: invalid (${formatIssues(result.error)})`);
  }
  return result.data;
}

export function writeJson<T>(file: string, schema: z.ZodType<T>, data: T): void {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(`${file}: refusing to write invalid data (${formatIssues(result.error)})`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result.data, null, 2) + '\n');
}