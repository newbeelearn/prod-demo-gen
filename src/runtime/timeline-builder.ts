import type { TimelineAction, TimelineFile, TimelineScene } from '../schemas/index';

export type OpenScene = Omit<TimelineScene, 'endMs'>;

export class TimelineBuilder {
  private readonly scenes: TimelineScene[] = [];
  private current: OpenScene | null = null;

  open(scene: OpenScene): void {
    if (this.current !== null) throw new Error('internal: a scene is already open');
    this.current = scene;
  }

  close(endMs: number): void {
    if (this.current === null) return;
    this.scenes.push({ ...this.current, endMs: Math.max(endMs, this.current.startMs) });
    this.current = null;
  }

  toFile(
    demo: string,
    video: string,
    size: { width: number; height: number },
    extra: { actions?: TimelineAction[]; pageUrl?: string | null } = {},
  ): TimelineFile {
    return {
      version: 1,
      demo,
      video,
      size,
      preRollMs: this.scenes.length > 0 ? this.scenes[0].startMs : 0,
      scenes: this.scenes.map((s) => ({ ...s })),
      actions: [...(extra.actions ?? [])].sort((a, b) => a.atMs - b.atMs),
      pageUrl: extra.pageUrl ?? null,
    };
  }
}
