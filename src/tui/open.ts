// The live view's `o` key: shows the command, asks, then opens the selected session in a new terminal. The view only
// reads, so what opens a session comes from outside, through `Opener`.
import type { Asking, Words } from "./ask.ts";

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

const OPENING: Words = { ask: "Open in a new terminal?", yes: "opens", no: "not opened", busy: "opening…" };

export function askOpen(asking: Asking, opener: Opener | undefined, key: string | undefined): Promise<void> | void {
  if (!opener) return asking.say("this view cannot open sessions");
  if (!key) return asking.say("no session selected");
  return asking.ask(OPENING, async () => {
    const { command, open } = await opener.prepare(key);
    return { command, run: open };
  });
}
