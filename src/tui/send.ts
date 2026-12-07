// The live view's `s` key, only under `wtop --send`: write a message to a done or closed session, see the exact
// command, and send it with `y`, as the web view's send box does. What sends comes from outside, through `Sender`.
import type { Asking, Change, Words } from "./ask.ts";
import { editField } from "./field.ts";
import { selectedKey, type State } from "./state.ts";

/** The web view's limit. */
export const MAX_MESSAGE = 8000;

export interface PreparedSend {
  /** The command with the start of the message, and the folder it runs in. */
  command: string;
  /** Checks everything again, then sends. */
  send: () => Promise<{ sent: boolean; said: string }>;
}

export interface Sender {
  /** Makes every check `wtop send` makes, running nothing. Fails with the reason it cannot send. */
  prepare: (key: string, message: string) => Promise<PreparedSend>;
}

type Pressed = { state: State; action?: "send" };

const SENDING: Words = { ask: "Send?", yes: "sends", no: "not sent", busy: "sending…" };
const tell = (state: State, notice: string): Pressed => ({ state: { ...state, notice } });

/** The web view offers a send box on the same rows: background sessions that finished, and closed ones. */
const takesMessage = (state: State, key: string) =>
  state.closed.some((s) => s.key === key) || state.sessions.some((s) => s.key === key && s.status === "done");

function write(state: State, key: string, pasted?: string): Pressed {
  const at = state.writing!;
  const draft = state.drafts[at] ?? "";
  if (key === "escape") return { state: { ...state, writing: undefined } }; // the draft is kept
  if (key === "enter") return draft.trim() ? { state: { ...state, writing: undefined }, action: "send" } : { state };
  const next = editField(draft, key, MAX_MESSAGE, pasted);
  return { state: next === undefined ? state : { ...state, drafts: { ...state.drafts, [at]: next } } };
}

/** Handles the key while the message field is open, and `s`. Undefined leaves it to the board. */
export function sendKey(state: State, key: string, pasted?: string): Pressed | undefined {
  if (state.writing !== undefined) return write(state, key, pasted);
  if (key !== "s" || state.help) return undefined;
  if (!state.canSend) return tell(state, "start the view with `wtop --send` to send a message from here");
  const at = selectedKey(state);
  if (!at) return tell(state, "no session selected");
  if (!takesMessage(state, at)) return tell(state, "only done and closed sessions take a message here");
  return { state: { ...state, writing: at, notice: undefined } };
}

/** Asks before sending the draft, and forgets it once it is sent. */
export function askSend(asking: Asking, change: Change, sender: Sender | undefined, key: string, message: string) {
  if (!sender) return asking.say("this view cannot send");
  return asking.ask(SENDING, async () => {
    const { command, send } = await sender.prepare(key, message);
    const run = async () => {
      const { sent, said } = await send();
      // Forget the draft only if it is still what was sent, so later typing is never lost.
      const forget = (state: State) =>
        state.drafts[key] === message ? { ...state, drafts: { ...state.drafts, [key]: "" } } : state;
      if (sent) change(forget);
      return said;
    };
    return { command, run };
  });
}
