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
  // false: the camera does not zoom in on the actions of this scene (when camera.auto is on)
  zoom?: boolean;
}

export interface FocusOptions {
  // how long the camera stays on the element, in ms (default 1500)
  pause?: number;
  // the zoom of this shot (default: as large as camera.focusZoom allows while the element fits)
  zoom?: number;
}

// what demo.focus() accepts: a Playwright locator (only boundingBox and scrollIntoViewIfNeeded are used)
export interface FocusTarget {
  boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  scrollIntoViewIfNeeded(): Promise<void>;
}

export interface Demo {
  scene(id: string, narration?: string | null, opts?: SceneOptions): Promise<void>;
  wait(ms: number): Promise<void>;
  end(): Promise<void>;
  // record mode: the camera moves to the element and stays there for the pause; other modes: nothing
  focus(target: FocusTarget, opts?: FocusOptions): Promise<void>;
  elapsedMs(): number;
}

export interface DemoHandle extends Demo {
  start(): Promise<void>;
  finish(passed: boolean): Promise<void>;
}
