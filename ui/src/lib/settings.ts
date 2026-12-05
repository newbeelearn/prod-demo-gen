// Turns the JSON schema of the settings into form fields, and edits settings objects by path.
// Pure functions: no DOM, no Preact (tested in tests/ui-lib.test.ts).

export interface SchemaNode {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  additionalProperties?: unknown;
  items?: SchemaNode;
  enum?: unknown[];
  const?: unknown;
  anyOf?: SchemaNode[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
}

export type FieldKind = 'string' | 'number' | 'integer' | 'boolean' | 'enum' | 'lines' | 'json';

export interface SettingField {
  path: string;
  group: string;
  kind: FieldKind;
  description: string;
  options: string[];
  defaultValue: unknown;
  min: number | null;
  max: number | null;
}

export type Settings = Record<string, unknown>;

function kindOf(node: SchemaNode): FieldKind {
  if (node.enum !== undefined && node.enum.every((v) => typeof v === 'string')) return 'enum';
  if (node.const !== undefined && typeof node.const === 'string') return 'enum';
  if (node.type === 'string') return 'string';
  if (node.type === 'integer') return 'integer';
  if (node.type === 'number') return 'number';
  if (node.type === 'boolean') return 'boolean';
  if (node.type === 'array' && node.items?.type === 'string' && node.items.enum === undefined) return 'lines';
  return 'json';
}

export function settingFields(schema: SchemaNode): SettingField[] {
  const out: SettingField[] = [];
  const walk = (node: SchemaNode, prefix: string): void => {
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      if (prefix === '' && key === '$schema') continue;
      const path = prefix === '' ? key : `${prefix}.${key}`;
      if (child.type === 'object' && child.properties !== undefined && Object.keys(child.properties).length > 0) {
        walk(child, path);
        continue;
      }
      const kind = kindOf(child);
      out.push({
        path,
        group: prefix === '' ? 'general' : prefix,
        kind,
        description: child.description ?? '',
        options: kind === 'enum' ? ((child.enum ?? [child.const]) as string[]) : [],
        defaultValue: child.default,
        min: child.minimum ?? child.exclusiveMinimum ?? null,
        max: child.maximum ?? null,
      });
    }
  };
  walk(schema, '');
  return out;
}

export function getPath(obj: unknown, path: string): unknown {
  let node = obj;
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined;
    node = (node as Settings)[part];
  }
  return node;
}

export function setPath(obj: Settings, path: string, value: unknown): Settings {
  const [head, ...rest] = path.split('.');
  if (rest.length === 0) return { ...obj, [head]: value };
  const child = obj[head];
  const base = typeof child === 'object' && child !== null && !Array.isArray(child) ? (child as Settings) : {};
  return { ...obj, [head]: setPath(base, rest.join('.'), value) };
}

export function unsetPath(obj: Settings, path: string): Settings {
  const [head, ...rest] = path.split('.');
  if (!(head in obj)) return obj;
  const { [head]: child, ...others } = obj;
  if (rest.length === 0) return others;
  if (typeof child !== 'object' || child === null || Array.isArray(child)) return obj;
  const next = unsetPath(child as Settings, rest.join('.'));
  return Object.keys(next).length === 0 ? others : { ...others, [head]: next };
}

export function formatValue(field: SettingField, value: unknown): string {
  if (value === undefined) return '';
  if (field.kind === 'lines' && Array.isArray(value)) return value.join('\n');
  if (field.kind === 'json') return JSON.stringify(value, null, 2);
  return String(value);
}

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

export function parseInput(field: SettingField, text: string): Parsed {
  switch (field.kind) {
    case 'string':
    case 'enum':
      return { ok: true, value: text };
    case 'boolean':
      return text === 'true' || text === 'false' ? { ok: true, value: text === 'true' } : { ok: false, error: 'choose true or false' };
    case 'integer':
    case 'number': {
      const n = Number(text);
      if (text.trim() === '' || !Number.isFinite(n)) return { ok: false, error: 'enter a number' };
      if (field.kind === 'integer' && !Number.isInteger(n)) return { ok: false, error: 'enter a whole number' };
      if (field.min !== null && n < field.min) return { ok: false, error: `must be at least ${field.min}` };
      if (field.max !== null && n > field.max) return { ok: false, error: `must be at most ${field.max}` };
      return { ok: true, value: n };
    }
    case 'lines':
      return { ok: true, value: text.split('\n') };
    case 'json':
      try {
        return { ok: true, value: JSON.parse(text) };
      } catch {
        return { ok: false, error: 'not valid JSON' };
      }
  }
}

export function matchesFilter(field: SettingField, filter: string): boolean {
  const f = filter.trim().toLowerCase();
  return f === '' || field.path.toLowerCase().includes(f) || field.description.toLowerCase().includes(f);
}
