export function findToneOnsetMs(pcm: Buffer, sampleRate: number, threshold: number): number | null {
  const count = Math.floor(pcm.length / 2);
  for (let i = 0; i < count; i++) {
    if (Math.abs(pcm.readInt16LE(i * 2)) >= threshold) return (i * 1000) / sampleRate;
  }
  return null;
}
