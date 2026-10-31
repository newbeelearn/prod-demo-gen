import { describe, it, expect } from 'vitest';
import { parse } from '@babel/parser';

const SRC = [
  "import { test, expect } from '../../src/demo-fixture';",
  '',
  "test('x', async ({ page }) => {",
  '  // a comment',
  "  await page.goto('/');",
  "  await demo.scene('intro', 'Hi.');",
  '});',
  '',
].join('\n');

function parseSrc(): any {
  return parse(SRC, { sourceType: 'module', plugins: ['typescript'] });
}

describe('@babel/parser assumptions', () => {
  it('parses a codegen-style TypeScript test into the expected node shapes', () => {
    const ast = parseSrc();
    const [imported, statement] = ast.program.body;
    expect(imported.type).toBe('ImportDeclaration');
    expect(imported.source.value).toBe('../../src/demo-fixture');
    expect(statement.type).toBe('ExpressionStatement');
    expect(statement.expression.type).toBe('CallExpression');
    expect(statement.expression.callee.type).toBe('Identifier');
    expect(statement.expression.callee.name).toBe('test');
    const callback = statement.expression.arguments[1];
    expect(callback.type).toBe('ArrowFunctionExpression');
    expect(callback.params[0].type).toBe('ObjectPattern');
    expect(callback.params[0].properties[0].type).toBe('ObjectProperty');
    expect(callback.params[0].properties[0].key.name).toBe('page');
    expect(callback.body.type).toBe('BlockStatement');
    expect(callback.body.body).toHaveLength(2);
  });

  it('gives exact offsets, 1-based line numbers and the comments', () => {
    const ast = parseSrc();
    const body = ast.program.body[1].expression.arguments[1].body;
    const first = body.body[0];
    expect(SRC.slice(first.start, first.end)).toBe("await page.goto('/');");
    expect(first.loc.start.line).toBe(5);
    expect(SRC.slice(body.end - 1, body.end)).toBe('}');
    expect(ast.comments).toHaveLength(1);
    expect(ast.comments[0].value).toBe(' a comment');
    expect(ast.comments[0].loc.start.line).toBe(4);
  });

  it('shows the shape of an await demo.scene marker', () => {
    const marker = parseSrc().program.body[1].expression.arguments[1].body.body[1];
    expect(marker.expression.type).toBe('AwaitExpression');
    const call = marker.expression.argument;
    expect(call.type).toBe('CallExpression');
    expect(call.callee.type).toBe('MemberExpression');
    expect(call.callee.object.name).toBe('demo');
    expect(call.callee.property.name).toBe('scene');
    expect(call.arguments[0].type).toBe('StringLiteral');
    expect(call.arguments[0].value).toBe('intro');
  });
});
