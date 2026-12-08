// Runs the live view: connects the session feed and the keyboard to the screen.
import { redirectDiagnostics } from "@/core/diagnostics.ts";
import type { Feed, Update } from "@/core/feed.ts";
import type { Session } from "@/core/session.ts";
import { type Announcement, createAnnouncer } from "./announce.ts";
import { type Running, startTerminal, type Ui } from "./draw.ts";
import { createAsking } from "./ask.ts";
import { askOpen, type Opener } from "./open.ts";
import { watchedOutput } from "./output.ts";
import { press } from "./press.ts";
import { screen } from "./screen.ts";
import { askSend, type Sender } from "./send.ts";
import { initialState, type State, selectedKey, withSessions } from "./state.ts";

const REDRAW_MS = 10_000; // keeps ages current

export interface App {
  feed: Pick<Feed, "subscribe" | "refresh">;
  matches: (session: Session) => boolean;
  color: boolean;
  /** Opens the selected session in a new terminal, for the `o` key. Without it, the key says it cannot. */
  opener?: Opener;
  /** Sends a message to the selected session, for the `s` key (`wtop --send`). Without it, the key says how. */
  sender?: Sender;
  /** Tells the person a session started needing them. Without it, the view stays quiet (`--quiet`). */
  notify?: (announcement: Announcement) => void;
  /** Runs the view in a terminal. Tests pass a screen of their own. */
  start?: (ui: Ui) => Running;
}

function createView(app: App, quit: () => void) {
  let state: State = { ...initialState(), canSend: Boolean(app.sender) };
  let page = 1;
  let running: Running | undefined;
  const change = (next: (current: State) => State) => {
    state = next(state);
    running?.redraw();
  };
  const asking = createAsking(change);
  const ui: Ui = {
    lines(size) {
      const drawn = screen(state, size, Date.now());
      ({ state, page } = drawn);
      return drawn.lines;
    },
    key(name, pasted) {
      // Ctrl-C quits as `q` does, so the exit code stays 0. Other Ctrl keys, such as Ctrl-Z, go to the terminal.
      if (name === "ctrl-c") {
        quit();
        return true;
      }
      if (name.startsWith("ctrl-")) return false;
      if (asking.checking()) return true; // a key typed now must not answer the question the check ends in
      const writing = state.writing;
      const result = press(state, name, page, pasted);
      state = result.state;
      if (result.action === "quit") quit();
      if (result.action === "refresh") app.feed.refresh();
      if (result.action === "open") void askOpen(asking, app.opener, selectedKey(state));
      if (result.action === "send" && writing) {
        void askSend(asking, change, app.sender, writing, state.drafts[writing] ?? "");
      }
      if (result.action === "confirm") void asking.confirm();
      if (result.action === "cancel") asking.cancel();
      return true;
    },
  };
  return { ui, change, loaded: () => state.loaded, attach: (r: Running) => (running = r) };
}

type View = ReturnType<typeof createView>;

function onUpdate(app: App, view: View, fail: (error: Error) => void) {
  const announce = createAnnouncer();
  return (update: Update) => {
    if (!("error" in update)) {
      const shown = { ...update, sessions: update.sessions.filter(app.matches) };
      view.change((state) => withSessions(state, shown, Date.now()));
      for (const announcement of announce(shown.sessions)) app.notify?.(announcement);
    } else if (view.loaded()) view.change((state) => ({ ...state, error: update.error }));
    else fail(new Error(update.error));
  };
}

/** Resolves when the user quits. Fails if the first update does. The terminal is restored before either happens. */
export function runView(app: App): Promise<void> {
  return new Promise((resolve, reject) => {
    const undo: (() => void)[] = [];
    let running: Running | undefined;
    let done = false;
    const cleanUp = () => {
      done = true;
      for (const step of undo.splice(0)) step();
    };
    const close = () => {
      if (done) return;
      running?.stop();
      cleanUp();
    };
    const view = createView(app, () => (close(), resolve()));
    // On a signal the terminal is already restored and the process is about to exit: unsubscribe and clear the timer.
    const start = app.start ?? ((ui: Ui) => startTerminal(ui, app.color, watchedOutput(), cleanUp));
    running = view.attach(start(view.ui));
    // Ctrl-C ends the view through the terminal, which restores itself first.
    void running.done.then(() => (close(), resolve()));
    undo.push(redirectDiagnostics((notice) => view.change((state) => ({ ...state, notice }))));
    const timer = setInterval(() => running?.redraw(), REDRAW_MS);
    undo.push(() => clearInterval(timer));
    const unsubscribe = app.feed.subscribe(onUpdate(app, view, (error) => (close(), reject(error))));
    if (done) unsubscribe();
    else undo.push(unsubscribe);
  });
}
