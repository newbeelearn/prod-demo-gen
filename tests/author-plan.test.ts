import { describe, it, expect } from 'vitest';
import type { ChatRequest, ChatResponse, LlmClient } from '../src/ai/llm';
import { makePlan } from '../src/author/plan';
import { resolveConfig } from '../src/schemas/index';

class ScriptedClient implements LlmClient {
  requests: ChatRequest[] = [];
  private answers: unknown[];
  constructor(answers: unknown[]) {
    this.answers = [...answers];
  }
  async chat(req: ChatRequest): Promise<ChatResponse> {
    this.requests.push(req);
    return { content: JSON.stringify(this.answers.shift()), completionTokens: 12, promptTokens: 80 };
  }
}

const config = resolveConfig({});
const input = {
  goal: 'filter the pages by the word tool',
  title: 'App',
  url: 'http://app.test/',
  product: 'Product: GSC',
  system: config.ai.prompt.authorPlanSystem,
  user: config.ai.prompt.authorPlan,
};

describe('makePlan', () => {
  it('builds the prompts from the settings and returns tidy steps', async () => {
    const client = new ScriptedClient([{ steps: ['  Type tool into the   Search Pages box ', '', 'Press Enter'] }]);
    const plan = await makePlan(client, input);
    expect(plan.steps).toEqual(['Type tool into the Search Pages box', 'Press Enter']);
    const [system, user] = client.requests[0].messages;
    expect(String(system.content)).toContain('You plan how to reach a goal on a web page.');
    expect(String(user.content)).toContain('Product: GSC');
    expect(String(user.content)).toContain('Goal: filter the pages by the word tool');
    expect(String(user.content)).toContain('Page: App (http://app.test/)');
    const schema = client.requests[0].jsonSchema?.schema as { properties: { steps: { maxItems: number } } };
    expect(schema.properties.steps.maxItems).toBe(12);
  });

  it('asks again when no step is left', async () => {
    const client = new ScriptedClient([{ steps: ['   '] }, { steps: ['Click Apply'] }]);
    const plan = await makePlan(client, input);
    expect(plan.attempts).toBe(2);
    expect(plan.steps).toEqual(['Click Apply']);
  });

  it('keeps at most eight steps', async () => {
    const many = Array.from({ length: 11 }, (_, i) => `Step ${i + 1}`);
    const plan = await makePlan(new ScriptedClient([{ steps: many }]), input);
    expect(plan.steps).toHaveLength(8);
  });
});
