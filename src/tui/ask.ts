// Asks before the view acts: shows the exact command, and only `y` runs it. The `o` and `s` keys both ask this way.
import type { State } from "./state.ts";

export interface Question {
  /** The exact command, shown before asking. */
  command: string;
  /** Runs it, and says what happened. */
  run: () => Promise<string>;
}

/** The words of one kind of question. */
export interface Words {
  /** Asked before the command, such as "Open in a new terminal?". */
  ask: string;
  /** What `y` does, such as "opens". */
  yes: string;
  /** Said when it does not happen, such as "not opened". */
  no: string;
  /** Said while it runs, such as "opening…". */
  busy: string;
}

export type Change = (next: (state: State) => State) => void;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createAsking(change: Change) {
  let pending: { question: Question; words: Words } | undefined;
  // While a check runs, the view takes no keys, so nothing typed meanwhile can answer the question it ends in.
  let checking = false;
  const say = (notice: string) => change((state) => ({ ...state, notice, confirm: undefined }));
  return {
    say,
    /** True while a check runs; the view then ignores keys. */
    checking: () => checking,
    async ask(words: Words, prepare: () => Promise<Question>): Promise<void> {
      if (checking || pending) return; // one question at a time
      checking = true;
      say("checking…");
      try {
        const question = await prepare();
        pending = { question, words };
        const confirm = `${words.ask} ${question.command}   y ${words.yes}, other keys cancel`;
        change((state) => ({ ...state, confirm }));
      } catch (error) {
        say(`${words.no}: ${reason(error)}`);
      } finally {
        checking = false;
      }
    },
    async confirm(): Promise<void> {
      const asked = pending;
      pending = undefined;
      if (!asked) return;
      say(asked.words.busy);
      try {
        say(await asked.question.run());
      } catch (error) {
        say(`${asked.words.no}: ${reason(error)}`);
      }
    },
    cancel(): void {
      if (pending) say(pending.words.no);
      pending = undefined;
    },
  };
}

export type Asking = ReturnType<typeof createAsking>;
