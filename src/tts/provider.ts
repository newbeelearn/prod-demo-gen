export interface TtsRequest {
  text: string;
  voice: string;
  model: string;
  format: 'wav';
  speed: number;
  extra: Record<string, unknown>;
}

export interface TtsProvider {
  synthesize(req: TtsRequest): Promise<Buffer>;
}