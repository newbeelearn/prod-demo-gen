export interface HoldInput {
  offsetMs: number;
  audioMs: number;
  padMs: number;
  elapsedMs: number;
}

export function computeHoldMs(input: HoldInput): number {
  return Math.max(0, input.offsetMs + input.audioMs + input.padMs - input.elapsedMs);
}
