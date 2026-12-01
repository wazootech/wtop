// The question `wtop send` and `wtop open` ask before they act. It imports no action, so any command may use it.
import { createInterface } from "node:readline/promises";

/** Asks on stderr, so stdout keeps only data. Only `y` or `yes` is a yes. */
export async function confirm(question: string): Promise<boolean> {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await prompt.question(`${question} [y/N] `)).trim());
  } finally {
    prompt.close();
  }
}
