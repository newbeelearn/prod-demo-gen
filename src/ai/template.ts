export function renderTemplate(lines: string[], vars: Record<string, string>, label: string): string {
  const replace = (line: string): string =>
    line.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
      if (!(name in vars)) {
        const valid = Object.keys(vars)
          .map((key) => `{{${key}}}`)
          .join(' ');
        throw new Error(`${label}: unknown placeholder {{${name}}} (use: ${valid})`);
      }
      return vars[name];
    });

  const out: string[] = [];
  for (const line of lines) {
    const onlyPlaceholder = /^\s*\{\{\w+\}\}\s*$/.test(line);
    const rendered = replace(line);
    if (onlyPlaceholder && rendered.trim() === '') continue;
    out.push(rendered);
  }
  return out
    .join('\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
