import type { TtsProvider, TtsRequest } from './provider';

export interface OpenAiOptions {
  baseURL: string;
  apiKey?: string;
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
}

export class OpenAiCompatibleProvider implements TtsProvider {
  private readonly baseURL: string;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly backoffMs: number;

  constructor(options: OpenAiOptions) {
    this.baseURL = options.baseURL.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.retries = options.retries ?? 2;
    this.backoffMs = options.backoffMs ?? 500;
  }

  async synthesize(req: TtsRequest): Promise<Buffer> {
    const url = `${this.baseURL}/audio/speech`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers['Authorization'] = `Bearer ${this.apiKey}`;
    const body = JSON.stringify({
      model: req.model,
      input: req.text,
      voice: req.voice,
      response_format: req.format,
      speed: req.speed,
      ...req.extra,
    });

    let lastError: Error = new Error('TTS request failed');
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.backoffMs * 2 ** (attempt - 1)));
      }
      let retryable = true;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (res.ok) return Buffer.from(await res.arrayBuffer());
        const detail = (await res.text()).slice(0, 200);
        lastError = new Error(`TTS request to ${url} failed: HTTP ${res.status} ${detail}`);
        retryable = res.status >= 500;
      } catch (e) {
        lastError = new Error(`TTS request to ${url} failed: ${(e as Error).message}`);
      }
      if (!retryable) break;
    }
    throw lastError;
  }
}