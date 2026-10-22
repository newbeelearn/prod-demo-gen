import type { TtsProvider, TtsRequest } from './provider';
import { makeToneWav } from './wav';

export function mockDurationMs(text: string): number {
  return Math.max(500, text.length * 60);
}

export class MockProvider implements TtsProvider {
  async synthesize(req: TtsRequest): Promise<Buffer> {
    return makeToneWav(mockDurationMs(req.text));
  }
}