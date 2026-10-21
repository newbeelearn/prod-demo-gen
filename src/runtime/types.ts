export interface SceneOptions {
  caption?: string;
  tts?: string;
  padMs?: number;
  offsetMs?: number;
}

export interface Demo {
  scene(id: string, narration?: string | null, opts?: SceneOptions): Promise<void>;
  wait(ms: number): Promise<void>;
  end(): Promise<void>;
}

export interface DemoHandle extends Demo {
  finish(passed: boolean): Promise<void>;
}