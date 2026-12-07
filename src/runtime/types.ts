export interface AiSceneOptions {
  hint?: string;
  context?: string;
  instructions?: string;
}

export interface SceneOptions {
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: number;
  offsetMs?: number;
  ai?: string | AiSceneOptions;
}

export interface Demo {
  scene(id: string, narration?: string | null, opts?: SceneOptions): Promise<void>;
  wait(ms: number): Promise<void>;
  end(): Promise<void>;
  elapsedMs(): number;
}

export interface DemoHandle extends Demo {
  start(): Promise<void>;
  finish(passed: boolean): Promise<void>;
}
