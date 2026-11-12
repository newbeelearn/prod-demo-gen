import { parse } from '@babel/parser';
import type { AstNode } from './source';

export function recordedStatements(source: string, label: string): string[][] {
  let ast: AstNode;
  try {
    ast = parse(source, { sourceType: 'module', plugins: ['typescript'] }) as unknown as AstNode;
  } catch (e) {
    throw new Error(`${label}: cannot parse (${(e as Error).message})`);
  }
  const tests = (ast.program as AstNode).body.filter(
    (s: AstNode) =>
      s.type === 'ExpressionStatement' &&
      s.expression.type === 'CallExpression' &&
      s.expression.callee.type === 'Identifier' &&
      s.expression.callee.name === 'test',
  );
  if (tests.length === 0) throw new Error(`${label}: no test(...) call found`);
  if (tests.length > 1) throw new Error(`${label}: expected exactly one test(), found ${tests.length}`);

  const callback = [...(tests[0].expression as AstNode).arguments]
    .reverse()
    .find((a: AstNode) => a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') as
    | AstNode
    | undefined;
  if (callback === undefined || callback.body.type !== 'BlockStatement') {
    throw new Error(`${label}: the test needs a function with a block body ({ ... })`);
  }

  return callback.body.body.map((statement: AstNode): string[] => {
    const lineStart = source.lastIndexOf('\n', statement.start - 1) + 1;
    const base = source.slice(lineStart, statement.start);
    const lines = source.slice(statement.start, statement.end).split(/\r?\n/);
    return lines.map((line, i) => (i > 0 && base.trim() === '' && line.startsWith(base) ? line.slice(base.length) : line));
  });
}

export function isGotoStatement(lines: string[]): boolean {
  return lines.length > 0 && lines[0].startsWith('await page.goto(');
}
