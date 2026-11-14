import type { SnapshotEntry } from './snapshot';

export type AuthorAction = 'click' | 'fill' | 'press' | 'select' | 'check';

export interface ActionChoice {
  action: AuthorAction;
  ref: string;
  value: string;
}

const ROLES: Record<AuthorAction, string[] | null> = {
  click: null,
  press: null,
  fill: ['textbox', 'searchbox', 'spinbutton', 'combobox'],
  select: ['combobox', 'listbox'],
  check: ['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'],
};

export function allowedRoles(action: AuthorAction): string[] | null {
  return ROLES[action];
}

export function roleAllows(action: AuthorAction, role: string): boolean {
  const roles = ROLES[action];
  return roles === null || roles.includes(role);
}

export function quote(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

export function describeChoice(choice: ActionChoice, entry: SnapshotEntry | undefined): string {
  const target = entry === undefined ? choice.ref : `${entry.role}${entry.name === '' ? '' : ` "${entry.name}"`}`;
  if (choice.action === 'fill') return `fill ${target} with "${choice.value}"`;
  if (choice.action === 'select') return `select "${choice.value}" in ${target}`;
  if (choice.action === 'press') return `press ${choice.value} in ${target}`;
  return `${choice.action} ${target}`;
}

export interface StatementResult {
  text: string;
  approximate: boolean;
}

export function statementFor(choice: ActionChoice, entries: SnapshotEntry[]): StatementResult | null {
  const entry = entries.find((e) => e.ref === choice.ref);
  if (entry === undefined) return null;
  const approximate = entry.frame !== '';
  const same = entries.filter((e) => e.ref !== null && e.frame === entry.frame && e.role === entry.role && e.name === entry.name);
  const options: string[] = [];
  if (entry.name !== '') options.push(`name: ${quote(entry.name)}`);
  const contained = entries.some(
    (e) => e.ref !== null && e.frame === entry.frame && e.role === entry.role && e.name !== entry.name && e.name.toLowerCase().includes(entry.name.toLowerCase()),
  );
  if (entry.name !== '' && contained) options.push('exact: true');
  let locator = `${approximate ? "page.frameLocator('iframe').first()" : 'page'}.getByRole(${quote(entry.role)}${options.length > 0 ? `, { ${options.join(', ')} }` : ''})`;
  if (same.length > 1) locator += `.nth(${same.findIndex((e) => e.ref === entry.ref)})`;
  const call =
    choice.action === 'fill'
      ? `fill(${quote(choice.value)})`
      : choice.action === 'press'
        ? `press(${quote(choice.value)})`
        : choice.action === 'select'
          ? `selectOption(${quote(choice.value)})`
          : choice.action === 'check'
            ? 'check()'
            : 'click()';
  return { text: `await ${locator}.${call};`, approximate };
}
