// The only file that imports the `tui` package (lint:imports enforces it). It runs the terminal: the alternate screen,
// raw input, Ctrl-C, Ctrl-Z, signals, resizes, and drawing only what changed. Everything it draws comes as lines.
import { createTestApp, type Frame, type Key, runApp, type StyleInput, text, type TerminalOutput } from "tui";
import type { Line, Tone } from "./lines.ts";
import type { Size } from "./screen.ts";

/** What the live view gives the terminal to run. */
export interface Ui {
  lines(size: Size): Line[];
  /** True when the view used the key. Ctrl-C and Ctrl-Z are left to the terminal. `pasted` is a paste's text. */
  key(name: string, pasted?: string): boolean;
}

export interface Running {
  redraw(): void;
  stop(): void;
  /** Settles when the view stops: 0 for `stop`, 130 for Ctrl-C. */
  done: Promise<number>;
}

// Status colors from wazoo.dev's design-system/tokens.json 1.3.0, `terminal.dark`, as hex; tui lowers it for terminals
// with fewer colors. The same values as the web view's --wz-status-* tokens in dark.
const WAZOO = { attention: "#ff8c00" } as const; // terminal.dark.attention, --wz-status-attention
// The terminal's own gray and red, which its theme keeps readable on a light or dark background. The token values are
// for one background, and a terminal does not say which one it has.
const GRAY = 8;
const RED = 1;

const TONES: Record<Tone, StyleInput> = {
  plain: {},
  muted: { fg: GRAY },
  strong: { bold: true },
  heading: { bold: true },
  needs: { fg: WAZOO.attention, bold: true },
  working: { bold: true },
  error: { fg: RED, bold: true },
  link: { fg: WAZOO.attention, underline: true },
};

function paint(frame: Frame, lines: Line[]): void {
  lines.forEach((line, y) => {
    let x = 0;
    for (const span of line) x = text(frame, x, y, span.text, { ...TONES[span.tone ?? "plain"], link: span.link });
  });
}

/** Key names as the view knows them: `j`, `enter`, `up`, a space as " ", and `ctrl-c` for a held Ctrl. */
function nameOf(key: Key): string {
  if (key.ctrl) return `ctrl-${key.base}`;
  return key.name === "char" ? key.text : key.name;
}

const options = (ui: Ui) => ({
  view: (frame: Frame) => paint(frame, ui.lines({ columns: frame.rect.columns, rows: frame.rect.rows })),
  keys: (key: Key) => ui.key(nameOf(key), key.name === "paste" ? key.text : undefined),
});

const RESUME_MS = 100;

/**
 * After Ctrl-Z, `tui` gives the terminal back and stops the process. Where the system ignores the stop, as for a
 * terminal's own program with no job control, nothing would ever take the terminal again, so continue after a moment
 * either way. A process that did stop runs this once it is continued, when it changes nothing. Still needed on tui
 * 0.3.0, where vercel-labs/tui#87 is open: see #38.
 */
function resumeAfterSuspend(key: Key): void {
  if (process.platform === "win32" || nameOf(key) !== "ctrl-z") return;
  setTimeout(() => process.kill(process.pid, "SIGCONT"), RESUME_MS);
}

/** `onSignal` runs after the terminal is restored on SIGHUP, SIGINT, SIGQUIT, or SIGTERM, just before the process exits. */
export function startTerminal(ui: Ui, color: boolean, output?: TerminalOutput, onSignal?: () => void): Running {
  const base = options(ui);
  const keys = (key: Key) => base.keys(key) || (resumeAfterSuspend(key), false);
  const app = runApp({ ...base, keys, colors: color ? undefined : "none", output, onSignal });
  return { redraw: app.redraw, stop: app.stop, done: app.done() };
}

/** The view on a screen of its own, for tests: press keys and read the screen back as text. */
export function testTerminal(ui: Ui, columns: number, rows: number) {
  let stopped = (_code: number) => {};
  const app = createTestApp({ ...options(ui), columns, rows });
  const running: Running = {
    redraw: () => (app.frame.redraw(), app.settle()),
    stop: () => stopped(0),
    done: new Promise((resolve) => (stopped = resolve)),
  };
  const press = (shortcut: string) => (shortcut === "ctrl+c" ? stopped(130) : app.press(shortcut), app.settle());
  return { running, press, screen: () => (app.settle(), app.screen()), cell: app.cell, resize: app.resize };
}
