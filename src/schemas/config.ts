import {
  DEFAULT_FACTS_PROMPT,
  DEFAULT_FACTS_SYSTEM,
  DEFAULT_PROPOSE_PROMPT,
  DEFAULT_PROPOSE_SYSTEM,
  DEFAULT_STYLES,
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_USER_PROMPT,
  DEFAULT_AUTHOR_PROMPT,
  DEFAULT_AUTHOR_SYSTEM,
  DEFAULT_BLOCK_WORDS,
} from './prompt-defaults';
import { z } from 'zod';

const TtsSchema = z.object({
  baseURL: z.string().min(1).default('http://localhost:8880/v1'),
  model: z.string().min(1).default('kokoro'),
  voice: z.string().min(1).default('af_heart'),
  format: z.literal('wav').default('wav'),
  speed: z.number().positive().default(1),
  extra: z.record(z.string(), z.unknown()).default({}),
  apiKey: z.string().optional(),
});

const VideoSchema = z.object({
  width: z.number().int().positive().default(1280),
  height: z.number().int().positive().default(800),
  fps: z.number().int().positive().default(30),
});

const BrowserSchema = z.object({
  channel: z.enum(['auto', 'chromium', 'chrome', 'msedge']).default('auto'),
});

const CameraSchema = z.object({
  auto: z.boolean().default(false),
  zoom: z.number().min(1).max(4).default(1.5),
  focusZoom: z.number().min(1).max(4).default(2.2),
  transitionMs: z.number().int().min(0).default(500),
  holdMs: z.number().int().min(0).default(1500),
  ripple: z.boolean().default(true),
  rippleColor: z.string().min(1).default('#3b82f6'),
});

const FrameSchema = z.object({
  style: z.enum(['none', 'browser', 'plain']).default('none'),
  preset: z.enum(['snow', 'ink', 'ocean', 'sunset']).default('snow'),
  background: z.string().min(1).optional(),
  bar: z.enum(['light', 'dark']).optional(),
  padding: z.number().int().min(0).default(48),
  radius: z.number().int().min(0).default(14),
  shadow: z.boolean().default(true),
  url: z.string().optional(),
});

const ASPECT_PATTERN = /^[1-9][0-9]?:[1-9][0-9]?$/;
const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// One more video of the demo in another shape: the recording cut to the shape (reframe) or the spec
// recorded again in a window of that shape (record), which shows the page's own layout for that size.
const FormatSchema = z
  .object({
    name: z.string().regex(NAME_PATTERN, 'a format name is kebab-case, like vertical or square-feed'),
    aspect: z.string().regex(ASPECT_PATTERN, 'aspect is width:height, like 9:16').default('9:16'),
    mode: z.enum(['reframe', 'record']).default('reframe'),
    fit: z.enum(['crop', 'pad']).default('crop'),
    width: z.number().int().min(160).max(3840).optional(),
    viewport: z
      .object({ width: z.number().int().min(200).max(3840), height: z.number().int().min(200).max(3840) })
      .optional(),
    mobile: z.boolean().default(false),
  })
  .refine((f) => f.name !== 'demo', { message: 'a format cannot be called "demo"', path: ['name'] });

const OutputsSchema = z.object({
  formats: z
    .array(FormatSchema)
    .default([])
    .refine((list) => new Set(list.map((f) => f.name)).size === list.length, 'two formats have the same name'),
  gif: z
    .object({
      enabled: z.boolean().default(false),
      width: z.number().int().min(120).max(1920).default(640),
      fps: z.number().int().min(1).max(30).default(12),
      maxSeconds: z.number().positive().default(20),
      scene: z.string().regex(NAME_PATTERN).optional(),
    })
    .prefault({}),
  poster: z
    .object({
      enabled: z.boolean().default(false),
      scene: z.string().regex(NAME_PATTERN).optional(),
      atMs: z.number().int().min(0).optional(),
    })
    .prefault({}),
});

const ReviewSchema = z.object({
  sheet: z.boolean().default(false),
  vision: z.boolean().default(false),
  imageWidth: z.number().int().min(160).max(1920).default(640),
});

const CaptionsSchema = z.object({
  fontName: z.string().default('Arial'),
  fontSize: z.number().int().positive().default(24),
  primaryColour: z.string().default('&H00FFFFFF'),
  outlineColour: z.string().default('&H00000000'),
  borderStyle: z.number().int().default(1),
  marginV: z.number().int().min(0).default(40),
  maxCharsPerLine: z.number().int().positive().default(42),
  maxLines: z.number().int().positive().default(2),
  minCueMs: z.number().int().positive().default(800),
});

const AudioSchema = z.object({
  loudnessLUFS: z.number().default(-16),
  trimSilence: z.boolean().default(true),
});

const LintSchema = z.object({
  msPerChar: z.number().positive().default(54),
  maxNarrationMs: z.number().int().positive().default(20000),
  maxTailMs: z.number().int().positive().default(4000),
  maxSilentSceneMs: z.number().int().positive().default(10000),
});

const LlmSchema = z.object({
  baseURL: z.string().min(1).default('http://localhost:8080/v1'),
  model: z.string().min(1).default('local'),
  apiKey: z.string().optional(),
  temperature: z.number().min(0).max(2).default(0.3),
  maxTokens: z.number().int().positive().default(512),
  timeoutMs: z.number().int().positive().default(120000),
  retries: z.number().int().min(0).max(5).default(2),
  jsonMode: z.enum(['json_schema', 'json_object', 'none']).default('json_schema'),
  extra: z.record(z.string(), z.unknown()).default({}),
});

const ObserveSchema = z.object({
  imageWidth: z.number().int().positive().default(768),
  imageQuality: z.number().int().min(1).max(100).default(70),
});

const BriefSchema = z.object({
  maxTextChars: z.number().int().positive().default(1500),
  maxChangeLines: z.number().int().positive().default(20),
  previousScenes: z.number().int().min(0).default(2),
});

const StyleSchema = z.union([
  z.string().min(1),
  z.object({
    text: z.string().min(1),
    minChars: z.number().int().positive().optional(),
    maxChars: z.number().int().positive().optional(),
  }),
]);

const PromptSchema = z.object({
  system: z.array(z.string()).default(DEFAULT_SYSTEM_PROMPT),
  user: z.array(z.string()).default(DEFAULT_USER_PROMPT),
  examples: z.array(z.object({ user: z.string().min(1), narration: z.string().min(1) })).default([]),
  factsSystem: z.array(z.string()).default(DEFAULT_FACTS_SYSTEM),
  facts: z.array(z.string()).default(DEFAULT_FACTS_PROMPT),
  proposeSystem: z.array(z.string()).default(DEFAULT_PROPOSE_SYSTEM),
  propose: z.array(z.string()).default(DEFAULT_PROPOSE_PROMPT),
  authorSystem: z.array(z.string()).default(DEFAULT_AUTHOR_SYSTEM),
  author: z.array(z.string()).default(DEFAULT_AUTHOR_PROMPT),
});

const AiSchema = z.object({
  narration: LlmSchema.prefault({}),
  implementer: LlmSchema.prefault({}),
  vision: LlmSchema.prefault({}),
  title: z.string().optional(),
  description: z.string().optional(),
  context: z.string().optional(),
  style: z.string().min(1).default('concise'),
  styles: z
    .record(z.string(), StyleSchema)
    .transform((user) => ({ ...DEFAULT_STYLES, ...user }))
    .prefault({}),
  level: z.enum(['steps', 'hint', 'text', 'facts', 'images']).default('text'),
  prompt: PromptSchema.prefault({}),
  author: z
    .object({
      role: z.enum(['narration', 'implementer']).default('narration'),
      maxElements: z.number().int().min(10).default(40),
      settleMs: z.number().int().min(0).default(1500),
      maxSteps: z.number().int().min(1).default(12),
      blockWords: z.array(z.string()).default(DEFAULT_BLOCK_WORDS),
      vision: z.enum(['off', 'screenshot']).default('off'),
      imageQuality: z.number().int().min(10).max(100).default(60),
    })
    .prefault({}),
  propose: z
    .object({
      role: z.enum(['narration', 'implementer']).default('narration'),
      maxScenes: z.number().int().min(1).default(12),
      minStatements: z.number().int().min(1).default(2),
    })
    .prefault({}),
  minChars: z.number().int().positive().default(30),
  maxChars: z.number().int().positive().default(220),
  observe: ObserveSchema.prefault({}),
  brief: BriefSchema.prefault({}),
});

export const ConfigSchema = z.object({
  tts: TtsSchema.prefault({}),
  padMs: z.number().int().min(0).default(400),
  trace: z.boolean().default(false),
  slowMo: z.number().int().min(0).default(1000),
  video: VideoSchema.prefault({}),
  browser: BrowserSchema.prefault({}),
  camera: CameraSchema.prefault({}),
  frame: FrameSchema.prefault({}),
  outputs: OutputsSchema.prefault({}),
  review: ReviewSchema.prefault({}),
  syncOffsetMs: z.number().int().default(0),
  captions: CaptionsSchema.prefault({}),
  audio: AudioSchema.prefault({}),
  lint: LintSchema.prefault({}),
  ai: AiSchema.prefault({}),
  pronunciations: z.record(z.string(), z.string()).default({}),
});

export type Config = z.output<typeof ConfigSchema>;
export type OutputFormat = z.output<typeof FormatSchema>;
export type ConfigInput = z.input<typeof ConfigSchema>;

export function defineConfig(config: ConfigInput): ConfigInput {
  return config;
}

export function resolveConfig(raw: unknown = {}): Config {
  return ConfigSchema.parse(raw);
}
