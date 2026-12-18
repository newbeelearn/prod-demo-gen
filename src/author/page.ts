import type { ActionChoice } from './statement';

export interface ProbePage {
  url(): string;
  title(): Promise<string>;
  viewport(): { width: number; height: number };
  snapshot(): Promise<string>;
  screenshot(): Promise<string>;
  options(ref: string): Promise<{ labels: string[] | null; info: string }>;
  act(choice: ActionChoice): Promise<void>;
  settle(ms: number): Promise<void>;
  // runs statements of a spec (Playwright code using page, expect and demo) in this page
  run(code: string): Promise<void>;
  close(): Promise<void>;
}

export interface OpenPageOptions {
  width: number;
  height: number;
  headed: boolean;
  channel?: 'chrome' | 'msedge';
  loadStorage?: string;
  settleMs: number;
  imageQuality: number;
}
