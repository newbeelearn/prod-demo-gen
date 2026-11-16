import { describe, it, expect } from 'vitest';
import { parseSnapshot } from '../src/author/snapshot';
import { describeChoice, quote, roleAllows, statementFor } from '../src/author/statement';

const entries = parseSnapshot(
  [
    '- button "Day" [ref=e1] [cursor=pointer]',
    '- button "Week" [ref=e2] [cursor=pointer]',
    '- button "Weekday" [ref=e3] [cursor=pointer]',
    '- textbox "Search Pages..." [ref=e4]',
    '- combobox "Month" [ref=e5]',
    '- checkbox "Compare previous" [ref=e6]',
    '- button "Apply" [ref=e7]',
    '- button "Apply" [ref=e8]',
    '- iframe [ref=e9]:',
    '  - button "Go" [ref=f1e1]',
  ].join('\n'),
);

describe('statementFor', () => {
  it('builds the statement for each action', () => {
    expect(statementFor({ action: 'click', ref: 'e3', value: '' }, entries)?.text).toBe(
      "await page.getByRole('button', { name: 'Weekday' }).click();",
    );
    expect(statementFor({ action: 'fill', ref: 'e4', value: "it's a tool" }, entries)?.text).toBe(
      "await page.getByRole('textbox', { name: 'Search Pages...' }).fill('it\\'s a tool');",
    );
    expect(statementFor({ action: 'press', ref: 'e4', value: 'Enter' }, entries)?.text).toBe(
      "await page.getByRole('textbox', { name: 'Search Pages...' }).press('Enter');",
    );
    expect(statementFor({ action: 'select', ref: 'e5', value: '8' }, entries)?.text).toBe(
      "await page.getByRole('combobox', { name: 'Month' }).selectOption('8');",
    );
    expect(statementFor({ action: 'check', ref: 'e6', value: '' }, entries)?.text).toBe(
      "await page.getByRole('checkbox', { name: 'Compare previous' }).check();",
    );
  });

  it('adds exact when another name contains this one, and nth for identical elements', () => {
    expect(statementFor({ action: 'click', ref: 'e1', value: '' }, entries)?.text).toBe(
      "await page.getByRole('button', { name: 'Day', exact: true }).click();",
    );
    expect(statementFor({ action: 'click', ref: 'e8', value: '' }, entries)?.text).toBe(
      "await page.getByRole('button', { name: 'Apply' }).nth(1).click();",
    );
  });

  it('marks elements inside an iframe as approximate and returns null for an unknown reference', () => {
    expect(statementFor({ action: 'click', ref: 'f1e1', value: '' }, entries)).toEqual({
      text: "await page.frameLocator('iframe').first().getByRole('button', { name: 'Go' }).click();",
      approximate: true,
    });
    expect(statementFor({ action: 'click', ref: 'e99', value: '' }, entries)).toBeNull();
  });
});

describe('roles and words', () => {
  it('checks which role an action fits', () => {
    expect(roleAllows('click', 'button')).toBe(true);
    expect(roleAllows('fill', 'textbox')).toBe(true);
    expect(roleAllows('fill', 'button')).toBe(false);
    expect(roleAllows('check', 'checkbox')).toBe(true);
    expect(roleAllows('select', 'textbox')).toBe(false);
  });

  it('quotes text and words an action', () => {
    expect(quote("a'b\\c")).toBe("'a\\'b\\\\c'");
    const entry = entries.find((e) => e.ref === 'e4');
    expect(describeChoice({ action: 'fill', ref: 'e4', value: 'tool' }, entry)).toBe('fill textbox "Search Pages..." with "tool"');
    expect(describeChoice({ action: 'press', ref: 'e4', value: 'Enter' }, entry)).toBe('press Enter in textbox "Search Pages..."');
    expect(describeChoice({ action: 'click', ref: 'e2', value: '' }, undefined)).toBe('click e2');
  });

  it('uses getByPlaceholder for a field without a name, and the role with nth for a field without anything', () => {
    const fields = parseSnapshot(
      [
        '- textbox [ref=e1]:',
        '  - /placeholder: Search Pages...',
        '- textbox [ref=e2]:',
        '  - /placeholder: Queries Search...',
        '- combobox [ref=e3]: "8"',
        '- combobox [ref=e4]: "2026"',
      ].join('\n'),
    );
    expect(statementFor({ action: 'fill', ref: 'e1', value: 'tool' }, fields)?.text).toBe(
      "await page.getByPlaceholder('Search Pages...').fill('tool');",
    );
    expect(statementFor({ action: 'select', ref: 'e4', value: '2026' }, fields)?.text).toBe(
      "await page.getByRole('combobox').nth(1).selectOption('2026');",
    );
    const same = parseSnapshot(['- textbox [ref=e1]:', '  - /placeholder: Search', '- textbox [ref=e2]:', '  - /placeholder: Search'].join('\n'));
    expect(statementFor({ action: 'press', ref: 'e2', value: 'Enter' }, same)?.text).toBe(
      "await page.getByPlaceholder('Search').nth(1).press('Enter');",
    );
    expect(describeChoice({ action: 'fill', ref: 'e1', value: 'tool' }, fields[0])).toBe('fill textbox "Search Pages..." with "tool"');
  });
});
