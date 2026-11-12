import { describe, it, expect } from 'vitest';
import { PassThrough } from 'node:stream';
import { askChoice } from '../src/choice';

function streams() {
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', (chunk) => {
    text += String(chunk);
  });
  return { input, output, text: () => text };
}

describe('askChoice', () => {
  it('returns the index of the typed number and prints the options', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b', 'c'], io);
    io.input.write('2\n');
    expect(await answer).toBe(1);
    expect(io.text()).toContain('Where?');
    expect(io.text()).toContain('  1) a');
    expect(io.text()).toContain('  3) c');
  });

  it('asks again after an invalid answer', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b', 'c'], io);
    io.input.write('9\nabc\n3\n');
    expect(await answer).toBe(2);
    expect(io.text()).toContain('please type a number from 1 to 3, or q');
  });

  it('q cancels', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b'], io);
    io.input.write('q\n');
    expect(await answer).toBeNull();
  });

  it('closed input cancels', async () => {
    const io = streams();
    const answer = askChoice('Where?', ['a', 'b'], io);
    io.input.end();
    expect(await answer).toBeNull();
  });
});
