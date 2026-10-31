import type { AstNode, ParsedSpec } from './source';

function indentOf(spec: ParsedSpec, line: number): string {
  const start = spec.lineStarts[line - 1];
  const end = spec.lineStarts[line] ?? spec.source.length;
  const match = /^[ \t]*/.exec(spec.source.slice(start, end));
  return match ? match[0] : '';
}

export function insertionPoint(spec: ParsedSpec, index: number): { offset: number; indent: string } {
  const { statements, body, source, lineStarts, comments } = spec;
  if (index < 0 || index > statements.length) throw new Error(`insertBefore ${index} is out of range`);

  if (index === statements.length) {
    const lineStart = lineStarts[body.loc.end.line - 1];
    const before = source.slice(lineStart, body.end - 1);
    if (before.trim() !== '') {
      throw new Error(
        'cannot add a marker at the end: the closing "}" of the test shares its line with code; put it on its own line',
      );
    }
    const last = statements[statements.length - 1] as AstNode | undefined;
    return { offset: lineStart, indent: last !== undefined ? indentOf(spec, last.loc.start.line) : before + '  ' };
  }

  const statement = statements[index];
  const line = statement.loc.start.line;
  if (source.slice(lineStarts[line - 1], statement.start).trim() !== '') {
    throw new Error(
      `cannot insert before statement ${index}: it shares its line with other code; put every statement on its own line`,
    );
  }

  const boundary = index === 0 ? body.start + 1 : statements[index - 1].end;
  const earlier = comments
    .filter((c) => c.start >= boundary && c.end <= statement.start)
    .sort((a, b) => b.start - a.start);
  let top = line;
  for (const comment of earlier) {
    const ownLine = source.slice(lineStarts[comment.loc.start.line - 1], comment.start).trim() === '';
    if (comment.loc.end.line === top - 1 && ownLine) top = comment.loc.start.line;
    else break;
  }
  return { offset: lineStarts[top - 1], indent: indentOf(spec, line) };
}

export function demoParamInsertion(spec: ParsedSpec): { offset: number; text: string } | null {
  const message = 'the test callback needs a destructured first parameter, e.g. async ({ page, demo }) => ...';
  const param = spec.callback.params[0] as AstNode | undefined;
  if (param === undefined || param.type !== 'ObjectPattern') throw new Error(message);
  const props: AstNode[] = param.properties;
  const hasDemo = props.some(
    (p) => p.type === 'ObjectProperty' && p.key !== undefined && p.key.type === 'Identifier' && p.key.name === 'demo',
  );
  if (hasDemo) return null;

  if (props.length === 0) return { offset: param.start + 1, text: ' demo ' };
  const lastEnd = props[props.length - 1].end;
  const closeAt = spec.source.indexOf('}', lastEnd);
  const comma = spec.source.slice(lastEnd, closeAt).indexOf(',');
  return comma >= 0 ? { offset: lastEnd + comma + 1, text: ' demo' } : { offset: lastEnd, text: ', demo' };
}

export function applyInsertions(spec: ParsedSpec, groups: Map<number, string[]>): string {
  if (groups.size === 0) return spec.source;
  const splices: { offset: number; index: number; text: string }[] = [];
  for (const [index, lines] of groups) {
    const { offset, indent } = insertionPoint(spec, index);
    splices.push({ offset, index, text: lines.map((l) => indent + l + spec.eol).join('') });
  }
  const param = demoParamInsertion(spec);

  splices.sort((a, b) => b.offset - a.offset || b.index - a.index);
  let out = spec.source;
  for (const s of splices) out = out.slice(0, s.offset) + s.text + out.slice(s.offset);
  if (param !== null) out = out.slice(0, param.offset) + param.text + out.slice(param.offset);
  return out;
}
