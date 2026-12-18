import { createHash } from 'node:crypto';
import { parse } from '@babel/parser';

export interface AstNode {
  type: string;
  start: number;
  end: number;
  loc: { start: { line: number; column: number }; end: { line: number; column: number } };
  [key: string]: any;
}

export interface ParsedSpec {
  source: string;
  eol: string;
  callback: AstNode;
  body: AstNode;
  statements: AstNode[];
  comments: AstNode[];
  lineStarts: number[];
}

export function lineStartsOf(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

export function hashText(text: string): string {
  return createHash('sha1').update(text.replace(/\s+/g, ' ').trim()).digest('hex');
}

export function fileHash(source: string): string {
  return createHash('sha256').update(source).digest('hex').slice(0, 12);
}

export function markerIdOf(statement: AstNode): string | null {
  if (statement.type !== 'ExpressionStatement') return null;
  const expression = statement.expression;
  if (expression.type !== 'AwaitExpression') return null;
  const call = expression.argument;
  if (call.type !== 'CallExpression') return null;
  const callee = call.callee;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed === true ||
    callee.object.type !== 'Identifier' ||
    callee.object.name !== 'demo' ||
    callee.property.type !== 'Identifier' ||
    callee.property.name !== 'scene'
  ) {
    return null;
  }
  const first = call.arguments[0];
  return first !== undefined && first.type === 'StringLiteral' ? first.value : null;
}

export interface MarkerDetails {
  id: string;
  idEnd: number;
  kind: 'missing' | 'null' | 'string' | 'other';
  value: string | null;
  range: [number, number] | null;
}

export function markerDetails(statement: AstNode): MarkerDetails | null {
  const id = markerIdOf(statement);
  if (id === null) return null;
  const call = statement.expression.argument;
  const first = call.arguments[0];
  const second = call.arguments[1];
  const base = { id, idEnd: first.end as number };
  if (second === undefined) return { ...base, kind: 'missing', value: null, range: null };
  const range: [number, number] = [second.start, second.end];
  if (second.type === 'NullLiteral' || (second.type === 'Identifier' && second.name === 'undefined')) {
    return { ...base, kind: 'null', value: null, range };
  }
  if (second.type === 'StringLiteral') return { ...base, kind: 'string', value: second.value, range };
  if (second.type === 'TemplateLiteral' && second.expressions.length === 0) {
    return { ...base, kind: 'string', value: second.quasis[0].value.cooked ?? '', range };
  }
  return { ...base, kind: 'other', value: null, range: null };
}

export function unawaitedDemoCall(statement: AstNode): string | null {
  if (statement.type !== 'ExpressionStatement') return null;
  const call = statement.expression;
  if (call.type !== 'CallExpression') return null;
  const callee = call.callee;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed === true ||
    callee.object.type !== 'Identifier' ||
    callee.object.name !== 'demo' ||
    callee.property.type !== 'Identifier'
  ) {
    return null;
  }
  const name = callee.property.name;
  return name === 'scene' || name === 'wait' || name === 'end' || name === 'focus' ? `demo.${name}` : null;
}

export function parseSpec(source: string, label: string): ParsedSpec {
  let ast: AstNode;
  try {
    ast = parse(source, { sourceType: 'module', plugins: ['typescript'] }) as unknown as AstNode;
  } catch (e) {
    throw new Error(`${label}: cannot parse (${(e as Error).message})`);
  }
  const program = ast.program as AstNode;

  const imported = program.body.some(
    (s: AstNode) => s.type === 'ImportDeclaration' && String(s.source.value).endsWith('demo-fixture'),
  );
  if (!imported) {
    throw new Error(`${label}: the spec does not import the demo fixture (see docs/writing-demos.md, step 2)`);
  }

  const tests = program.body.filter(
    (s: AstNode) =>
      s.type === 'ExpressionStatement' &&
      s.expression.type === 'CallExpression' &&
      s.expression.callee.type === 'Identifier' &&
      s.expression.callee.name === 'test',
  );
  if (tests.length === 0) throw new Error(`${label}: no test(...) call found`);
  if (tests.length > 1) throw new Error(`${label}: expected exactly one test() per spec file, found ${tests.length}`);

  const call = tests[0].expression as AstNode;
  const callback = [...call.arguments]
    .reverse()
    .find((a: AstNode) => a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') as
    | AstNode
    | undefined;
  if (callback === undefined) throw new Error(`${label}: the test needs a function callback`);
  if (callback.body.type !== 'BlockStatement') {
    throw new Error(`${label}: the test callback must have a block body ({ ... })`);
  }

  return {
    source,
    eol: source.includes('\r\n') ? '\r\n' : '\n',
    callback,
    body: callback.body,
    statements: callback.body.body,
    comments: ast.comments ?? [],
    lineStarts: lineStartsOf(source),
  };
}
