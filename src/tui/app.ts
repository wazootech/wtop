// Runs the live view: connects the session feed and the keyboard to the screen.
import { redirectDiagnostics } from "@/core/diagnostics.ts";
import type { Feed, Update } from "@/core/feed.ts";
import type { Session } from "@/core/session.ts";
import { render } from "./frame.ts";
import { decodeKeys } from "./keys.ts";
import { createOpening, type Opener } from "./open.ts";
import { initialState, press, selectedIndex, type State, visible, withSessions } from "./state.ts";
import type { Screen } from "./terminal.ts";

const TICK_MS = 500; // how often to look for a size change that sent no event, as can happen on Windows
const REDRAW_MS = 10_000; // keeps ages current

export interface App {
  feed: Pick<Feed, "subscribe" | "refresh">;
  screen: Screen;
  matches: (session: Session) => boolean;
  color: boolean;
  /** Opens the selected session in a new terminal, for the `o` key. Without it, the key says it cannot. */
  opener?: Opener;
}

function createView({ screen, color }: App) {
  let state = initialState();
  let page = 1;
  let drawn = { at: 0, size: "" };
  function draw() {
    const size = screen.size();
    const now = Date.now();
    const frame = render(state, size, { tty: true, color, width: size.columns, now });
    ({ state, page } = frame);
    drawn = { at: now, size: `${size.columns}x${size.rows}` };
    screen.draw(frame.lines);
  }
  return {
    draw,
    loaded: () => state.loaded,
    selected: () => visible(state)[selectedIndex(state)]?.key,
    change(next: (current: State) => State) {
      state = next(state);
      draw();
    },
    press(key: string) {
      const result = press(state, key, page);
      state = result.state;
      return result.action;
    },
    tick() {
      const { columns, rows } = screen.size();
      if (drawn.size !== `${columns}x${rows}` || Date.now() - drawn.at >= REDRAW_MS) draw();
    },
  };
}

type View = ReturnType<typeof createView>;
type Opening = ReturnType<typeof createOpening>;

function onKeys(app: App, view: View, opening: Opening, quit: () => void) {
  let held = "";
  return (chunk: string) => {
    const read = decodeKeys(chunk, held);
    held = read.held;
    for (const key of read.keys) {
      const action = view.press(key);
      if (action === "quit") return quit();
      if (action === "refresh") app.feed.refresh();
      if (action === "suspend") return app.screen.suspend();
      if (action === "open") void opening.ask(view.selected());
      if (action === "confirm") void opening.confirm();
      if (action === "cancel") opening.cancel();
    }
    view.draw();
  };
}

function onUpdate(app: App, view: View, fail: (error: Error) => void) {
  return (update: Update) => {
    if (!("error" in update)) {
      const shown = update.sessions.filter(app.matches);
      view.change((state) => withSessions(state, shown, Date.now(), update.layout));
    } else if (view.loaded()) view.change((state) => ({ ...state, error: update.error }));
    else fail(new Error(update.error));
  };
}

/**
 * Resolves when the user quits, with the signal if one ended it. Fails if the first update does. The terminal is
 * restored before either happens.
 */
export function runView(app: App): Promise<NodeJS.Signals | undefined> {
  const view = createView(app);
  return new Promise((resolve, reject) => {
    const undo: (() => void)[] = [];
    let done = false;
    const close = () => {
      done = true;
      for (const step of undo.splice(0)) step();
      app.screen.close();
    };
    const finish = (signal?: NodeJS.Signals) => (close(), resolve(signal));
    const fail = (error: Error) => (close(), reject(error));
    undo.push(redirectDiagnostics((notice) => view.change((state) => ({ ...state, notice }))));
    // Opening finishes after a key, so it must not draw once the view has closed.
    const opening = createOpening(app.opener, (next) => done || view.change(next));
    app.screen.onInput(onKeys(app, view, opening, finish));
    app.screen.onResize(view.draw);
    // Ctrl-C normally arrives as a key. A real interrupt signal means the same thing.
    app.screen.onSignal((signal) => finish(signal === "SIGINT" ? undefined : signal));
    const timer = setInterval(view.tick, TICK_MS);
    undo.push(() => clearInterval(timer));
    view.draw();
    const unsubscribe = app.feed.subscribe(onUpdate(app, view, fail));
    if (done) unsubscribe();
    else undo.push(unsubscribe);
  });
}
