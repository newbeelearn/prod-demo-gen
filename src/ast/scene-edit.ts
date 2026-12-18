import * as fs from 'node:fs';
import { SCENE_ID_PATTERN } from '../schemas/index';
import { markerStatement, oneLine, type Edit } from './edits';
import { markerIdOf, parseSpec, type AstNode } from './source';

export interface SceneFields {
  id: string;
  narration: string | null;
  caption?: string;
  tts?: string;
  voice?: string;
  padMs?: number;
  offsetMs?: number;
  ai?: string;
  zoom?: boolean;
}

export interface SceneChange {
  id?: string;
  narration?: string | null;
  caption?: string | null;
  tts?: string | null;
  voice?: string | null;
  padMs?: number | null;
  offsetMs?: number | null;
  ai?: string | null;
  // false: no automatic zoom in this scene; null: remove the option (zoom as the settings say)
  zoom?: boolean | null;
}

export interface SceneEditResult {
  text: string;
  statement: string | null;
}

const STRING_OPTIONS = ['caption', 'tts', 'voice', 'ai'] as const;
const NUMBER_OPTIONS = ['padMs', 'offsetMs'] as const;

function plainString(node: AstNode): string | null {
  if (node.type === 'StringLiteral') return node.value as string;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked ?? '';
  return null;
}

export function sceneFields(statement: AstNode, id: string): SceneFields {
  const args = statement.expression.argument.arguments as AstNode[];
  const byHand = (what: string): Error => new Error(`scene "${id}": ${what}; edit it by hand`);
  if (args.length > 3) throw byHand('the marker has more than three arguments');

  let narration: string | null = null;
  const second = args[1];
  if (second !== undefined && second.type !== 'NullLiteral' && !(second.type === 'Identifier' && second.name === 'undefined')) {
    narration = plainString(second);
    if (narration === null) throw byHand('its narration is not a plain string');
  }

  const fields: SceneFields = { id, narration };
  const third = args[2];
  if (third === undefined) return fields;
  if (third.type !== 'ObjectExpression') throw byHand('its options are not an object literal');
  for (const prop of third.properties as AstNode[]) {
    if (prop.type !== 'ObjectProperty' || prop.computed === true) throw byHand('its options use spread or computed keys');
    const key = prop.key.type === 'Identifier' ? (prop.key.name as string) : plainString(prop.key);
    if ((STRING_OPTIONS as readonly string[]).includes(key ?? '')) {
      const value = plainString(prop.value);
      if (value === null) throw byHand(`option ${key} is not a plain string`);
      fields[key as (typeof STRING_OPTIONS)[number]] = value;
    } else if (key === 'zoom') {
      if (prop.value.type !== 'BooleanLiteral') throw byHand('option zoom is not true or false');
      fields.zoom = prop.value.value as boolean;
    } else if ((NUMBER_OPTIONS as readonly string[]).includes(key ?? '')) {
      if (prop.value.type !== 'NumericLiteral') throw byHand(`option ${key} is not a plain number`);
      fields[key as (typeof NUMBER_OPTIONS)[number]] = prop.value.value as number;
    } else {
      throw byHand(`option ${String(key)} is not known to pdg scene`);
    }
  }
  return fields;
}

function findMarker(source: string, file: string, id: string): { statement: AstNode; ids: string[] } {
  const spec = parseSpec(source, file);
  const ids: string[] = [];
  let found: AstNode | null = null;
  for (const statement of spec.statements) {
    const markerId = markerIdOf(statement);
    if (markerId === null) continue;
    ids.push(markerId);
    if (markerId === id) found = statement;
  }
  if (found === null) throw new Error(`scene "${id}" not found in ${file}`);
  return { statement: found, ids };
}

export function updateScene(file: string, id: string, change: SceneChange, opts: { dryRun?: boolean } = {}): SceneEditResult {
  const source = fs.readFileSync(file, 'utf8');
  const { statement, ids } = findMarker(source, file, id);
  const next: SceneFields = { ...sceneFields(statement, id) };

  if (change.id !== undefined && change.id !== id) {
    if (!SCENE_ID_PATTERN.test(change.id)) throw new Error(`scene id "${change.id}" must be kebab-case`);
    if (ids.includes(change.id)) throw new Error(`scene id "${change.id}" already exists`);
    next.id = change.id;
  }
  if (change.narration !== undefined) {
    if (change.narration !== null && oneLine(change.narration) === '') throw new Error(`scene "${id}": narration is empty`);
    next.narration = change.narration;
  }
  for (const key of STRING_OPTIONS) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (oneLine(value) === '') throw new Error(`scene "${id}": ${key} is empty`);
    else next[key] = value;
  }
  for (const key of NUMBER_OPTIONS) {
    const value = change[key];
    if (value === undefined) continue;
    if (value === null) delete next[key];
    else if (!Number.isInteger(value) || value < 0) throw new Error(`scene "${id}": ${key} must be a whole number of 0 or more`);
    else next[key] = value;
  }

  if (change.zoom !== undefined) {
    if (change.zoom === null) delete next.zoom;
    else next.zoom = change.zoom;
  }

  const text = markerStatement({ ...next, insertBefore: 0 } as Edit);
  const out = source.slice(0, statement.start) + text + source.slice(statement.end);
  if (opts.dryRun !== true) fs.writeFileSync(file, out);
  return { text: out, statement: text };
}

export function removeScene(file: string, id: string, opts: { dryRun?: boolean } = {}): SceneEditResult {
  const source = fs.readFileSync(file, 'utf8');
  const { statement } = findMarker(source, file, id);
  let start = statement.start as number;
  let end = statement.end as number;
  const lineStart = source.lastIndexOf('\n', start - 1) + 1;
  const newline = source.indexOf('\n', end);
  const lineEnd = newline === -1 ? source.length : newline + 1;
  const before = source.slice(lineStart, start);
  const after = source.slice(end, lineEnd);
  if (before.trim() === '' && after.trim() === '') {
    start = lineStart;
    end = lineEnd;
  }
  const out = source.slice(0, start) + source.slice(end);
  if (opts.dryRun !== true) fs.writeFileSync(file, out);
  return { text: out, statement: null };
}

export interface SceneEntry {
  id: string;
  line: number;
  editable: boolean;
  fields: SceneFields | null;
  reason: string | null;
}

export function sceneListOf(source: string, file: string): SceneEntry[] {
  const spec = parseSpec(source, file);
  const out: SceneEntry[] = [];
  for (const statement of spec.statements) {
    const id = markerIdOf(statement);
    if (id === null) continue;
    const line = statement.loc.start.line as number;
    try {
      out.push({ id, line, editable: true, fields: sceneFields(statement, id), reason: null });
    } catch (e) {
      out.push({ id, line, editable: false, fields: null, reason: (e as Error).message });
    }
  }
  return out;
}