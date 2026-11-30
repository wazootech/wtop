// The only part of the live view that touches the real terminal.
import type { Size } from "./frame.ts";

const ENTER = "\u001b[?1049h\u001b[?25l\u001b[?7l"; // alternate screen, no cursor, no line wrap
const LEAVE = "\u001b[?7h\u001b[?25h\u001b[?1049l";
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const RESUME_MS = 100;

type Listener = Parameters<NodeJS.EventEmitter["on"]>[1];

export interface Screen {
  size(): Size;
  draw(lines: string[]): void;
  onInput(listener: (chunk: string) => void): void;
  onResize(listener: () => void): void;
  onSignal(listener: (signal: NodeJS.Signals) => void): void;
  /** Hands the terminal back to the shell until the process is continued. Does nothing on Windows. */
  suspend(): void;
  /** Restores the terminal. Safe to call more than once. */
  close(): void;
}

function enter(): void {
  process.stdout.write(ENTER);
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  process.stdin.resume();
}

function leave(): void {
  process.stdout.write(LEAVE);
  process.stdin.setRawMode(false);
  process.stdin.pause();
}

/** Restores the terminal however the process ends, and returns how to stop listening. */
function guard(close: () => void): () => void {
  const crash = (error: Error) => {
    close();
    console.error(`wtop: ${error.stack ?? error.message}`);
    process.exit(1);
  };
  process.on("exit", close);
  process.on("uncaughtException", crash);
  return () => {
    process.off("exit", close);
    process.off("uncaughtException", crash);
  };
}

const rows = () => process.stdout.rows || 24;

function draw(lines: string[]): void {
  // Each line is cleared before it is written: clearing after a full-width line would erase its last character.
  const below = lines.length < rows() ? "\r\n\u001b[J" : "";
  process.stdout.write(`\u001b[H${lines.map((line) => `\u001b[2K${line}`).join("\r\n")}${below}`);
}

export function openScreen(): Screen {
  const undo: (() => void)[] = [];
  let open = true;
  let redraw = () => {};
  const listen = (target: NodeJS.EventEmitter, event: string, listener: Listener) => {
    target.on(event, listener);
    undo.push(() => target.off(event, listener));
  };
  const close = () => {
    if (!open) return;
    open = false;
    for (const step of undo.splice(0)) step();
    leave();
  };
  const resume = () => {
    if (!open) return;
    enter();
    redraw();
  };
  enter();
  undo.push(guard(close));
  listen(process, "SIGCONT", resume);
  return {
    size: () => ({ columns: process.stdout.columns || 80, rows: rows() }),
    draw,
    onInput: (listener) => listen(process.stdin, "data", listener),
    onResize: (listener) => {
      redraw = listener;
      listen(process.stdout, "resize", listener);
    },
    onSignal: (listener) => {
      for (const signal of SIGNALS) listen(process, signal, () => listener(signal));
    },
    suspend: () => {
      if (process.platform === "win32") return;
      leave();
      process.kill(process.pid, "SIGTSTP");
      // The system ignores the request when there is no job control, and then no SIGCONT ever arrives. Take the
      // terminal back after a moment either way. A process that did stop runs this once it is continued.
      setTimeout(resume, RESUME_MS);
    },
    close,
  };
}
