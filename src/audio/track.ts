export interface PlacedClip {
  startMs: number;
  pcm: Buffer;
}

export function mixTrack(clips: PlacedClip[], totalMs: number, sampleRate: number = 24000): Buffer {
  const total = Math.round((totalMs * sampleRate) / 1000);
  const out = Buffer.alloc(total * 2);
  for (const clip of clips) {
    const offset = Math.round((clip.startMs * sampleRate) / 1000);
    const count = Math.floor(clip.pcm.length / 2);
    for (let i = 0; i < count; i++) {
      const index = offset + i;
      if (index < 0 || index >= total) continue;
      const sum = out.readInt16LE(index * 2) + clip.pcm.readInt16LE(i * 2);
      out.writeInt16LE(Math.max(-32768, Math.min(32767, sum)), index * 2);
    }
  }
  return out;
}
