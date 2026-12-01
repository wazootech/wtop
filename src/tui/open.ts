// The live view's `o` key: shows the command, asks, then opens the selected session in a new terminal. The view only
// reads, so what opens a session comes from outside, through `Opener`.
import type { State } from "./state.ts";

export interface Prepared {
  /** The exact command, shown before asking. */
  command: string;
  /** Starts the terminal, and says what happened. */
  open: () => Promise<string>;
}

export interface Opener {
  /** Checks the session and finds a terminal, running nothing. Fails with the reason it cannot be opened. */
  prepare: (key: string) => Promise<Prepared>;
}

type Change = (next: (state: State) => State) => void;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createOpening(opener: Opener | undefined, change: Change) {
  let pending: Prepared | undefined;
  const say = (notice: string) => change((state) => ({ ...state, notice, confirm: undefined }));
  return {
    async ask(key: string | undefined): Promise<void> {
      if (!opener) return say("this view cannot open sessions");
      if (!key) return say("no session selected");
      try {
        const prepared = await opener.prepare(key);
        pending = prepared;
        change((state) => ({
          ...state,
          confirm: `Open in a new terminal? ${prepared.command}   y opens, other keys cancel`,
        }));
      } catch (error) {
        say(`not opened: ${reason(error)}`);
      }
    },
    async confirm(): Promise<void> {
      const prepared = pending;
      pending = undefined;
      if (!prepared) return;
      say("opening…");
      try {
        say(await prepared.open());
      } catch (error) {
        say(`not opened: ${reason(error)}`);
      }
    },
    cancel(): void {
      pending = undefined;
      say("not opened");
    },
  };
}
