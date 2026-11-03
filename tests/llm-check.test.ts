import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import {
  DEFAULT_IMAGE_CHECK_PROMPT,
  formatLlmCheck,
  llmCheck,
} from '../src/stages/llm-check';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: ChatResponse[];
  constructor(answers: ChatResponse[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return this.answers.shift() as ChatResponse;
  }
}

const config = resolveConfig({});
const ANSWER = '{"reply":"Hello there!","words":2}';

describe('llmCheck', () => {
  it('reports the answer, the attempts and the token speed', async () => {
    const client = new ScriptedClient([{ content: ANSWER, promptTokens: 40, completionTokens: 12 }]);
    const result = await llmCheck({ config, client });
    expect(result).toMatchObject({
      role: 'narration',
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      promptTokens: 40,
      completionTokens: 12,
      sawThinking: false,
      jsonModeUsed: 'json_schema',
      image: null,
    });
    expect(result.tokensPerSecond).toBeGreaterThan(0);
  });

  it('notices a think block and checks the implementer role with its own settings', async () => {
    const cfg = resolveConfig({ ai: { implementer: { model: 'big-model' } } });
    const client = new ScriptedClient([
      { content: '<' + 'think>hm<' + '/think>{"reply":"Hi.","words":1}', promptTokens: 5, completionTokens: 30 },
    ]);
    const result = await llmCheck({ config: cfg, client, role: 'implementer' });
    expect(result.role).toBe('implementer');
    expect(result.model).toBe('big-model');
    expect(result.sawThinking).toBe(true);
  });

  it('notices reasoning that the server keeps outside the answer', async () => {
    const client = new ScriptedClient([{ content: ANSWER, reasoningChars: 400 }]);
    const result = await llmCheck({ config, client });
    expect(result.sawThinking).toBe(true);
    expect(result.reasoningChars).toBe(400);
  });

  it('uses the settings of the vision role', async () => {
    const cfg = resolveConfig({ ai: { vision: { baseURL: 'http://localhost:8090/v1', model: 'lfm3-omni' } } });
    const client = new ScriptedClient([{ content: ANSWER }]);
    const result = await llmCheck({ config: cfg, client, role: 'vision' });
    expect(result).toMatchObject({ role: 'vision', baseURL: 'http://localhost:8090/v1', model: 'lfm3-omni' });
  });

  it('sends the image as a data URL with the image system prompt', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-img-')), 'shot.jpg');
    fs.writeFileSync(file, Buffer.from('fakejpegbytes'));
    const client = new ScriptedClient([{ content: ANSWER }]);
    const result = await llmCheck({ config, client, role: 'vision', imagePath: file });
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('Base every answer only on what can be seen');
    const parts = user.content as { type: string; image_url?: { url: string }; text?: string }[];
    expect(parts[0].type).toBe('image_url');
    expect(parts[0].image_url?.url).toBe(`data:image/jpeg;base64,${Buffer.from('fakejpegbytes').toString('base64')}`);
    expect(parts[1]).toEqual({ type: 'text', text: DEFAULT_IMAGE_CHECK_PROMPT });
    expect(result.image).toBe(file);
    expect(result.imageKb).toBe(0);
  });

  it('rejects an unsupported image type', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pdg-img-')), 'shot.gif');
    fs.writeFileSync(file, 'x');
    await expect(
      llmCheck({ config, client: new ScriptedClient([{ content: ANSWER }]), imagePath: file }),
    ).rejects.toThrow(/unsupported image type/);
  });
});

describe('formatLlmCheck', () => {
  it('prints one line per fact, the image line and advice when the model thinks', () => {
    const base = {
      role: 'narration' as const,
      baseURL: 'http://localhost:8080/v1',
      model: 'local',
      jsonModeConfigured: 'json_schema' as const,
      jsonModeUsed: 'json_object' as const,
      attempts: 1,
      reply: 'Hello there!',
      words: 2,
      latencyMs: 1850,
      promptTokens: 61,
      completionTokens: 24,
      tokensPerSecond: 13,
      sawThinking: false,
      image: null,
      imageKb: null,
    };
    const text = formatLlmCheck(base);
    expect(text).toContain('llm check (narration)');
    expect(text).toContain('json_schema (configured) -> json_object (used)');
    expect(text).toContain('prompt 61, completion 24 (13 tokens/s)');
    expect(text).toContain('thinking:    not seen');
    expect(text).not.toContain('image:');
    expect(formatLlmCheck({ ...base, sawThinking: true, reasoningChars: 12 })).toContain('enable_thinking: false');
    expect(formatLlmCheck({ ...base, image: 'a/b.jpg', imageKb: 42 })).toContain('image:       a/b.jpg (42 KB)');
  });
});
