import type { ActionChoice } from './statement';

export interface Mark {
  n: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProbePage {
  url(): string;
  title(): Promise<string>;
  viewport(): { width: number; height: number };
  snapshot(): Promise<string>;
  screenshot(marks: Mark[]): Promise<string>;
  act(choice: ActionChoice): Promise<void>;
  settle(ms: number): Promise<void>;
  close(): Promise<void>;
}

export interface OpenPageOptions {
  width: number;
  height: number;
  headed: boolean;
  loadStorage?: string;
  settleMs: number;
  imageQuality: number;
}
