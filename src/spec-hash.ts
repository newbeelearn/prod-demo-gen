import { createHash } from 'node:crypto';
import * as fs from 'node:fs';

export function specHashOf(file: string): string {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
}
