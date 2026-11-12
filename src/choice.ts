import * as readline from 'node:readline';

export interface ChoiceIo {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

export async function askChoice(
  question: string,
  options: string[],
  io: ChoiceIo = { input: process.stdin, output: process.stdout },
): Promise<number | null> {
  io.output.write(`${question}\n`);
  options.forEach((option, i) => io.output.write(`  ${i + 1}) ${option}\n`));
  io.output.write('  q) cancel\n> ');

  const rl = readline.createInterface({ input: io.input, output: io.output });
  try {
    for await (const line of rl) {
      const text = line.trim().toLowerCase();
      if (text === 'q') return null;
      const n = Number.parseInt(text, 10);
      if (String(n) === text && n >= 1 && n <= options.length) return n - 1;
      io.output.write(`please type a number from 1 to ${options.length}, or q\n> `);
    }
    return null;
  } finally {
    rl.close();
  }
}
