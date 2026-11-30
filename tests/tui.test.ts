import { expect, test } from "bun:test";
import type { Session } from "@/core/session.ts";
import { table } from "@/output/text.ts";
import { cut, width, wrap } from "@/output/width.ts";
import { render } from "@/tui/frame.ts";
import { decodeKeys } from "@/tui/keys.ts";
import { initialState, press, type State, visible, withSessions } from "@/tui/state.ts";
import { session } from "./records.ts";

const style = { tty: true, color: false, width: 80, now: 100_000_000 };
const many = (count: number): Session[] =>
  Array.from({ length: count }, (_, i) => session({ key: `s${i}`, title: `Task ${i}`, lastActivity: 1000 - i }));
const loaded = (sessions: Session[]) => withSessions(initialState(), sessions, 1);
const keys = (state: State, ...names: string[]) =>
  names.reduce((current, name) => press(current, name, 5).state, state);

test("fits text by terminal columns, keeping characters whole", () => {
  expect(cut("日本語テキスト", 7)).toBe("日本語…");
  expect(cut("short", 10)).toBe("short");
  expect(cut("a👨‍👩‍👧b", 3)).toBe("a…");
  expect(wrap("alpha beta gamma", 10)).toEqual(["alpha beta", "gamma"]);
  expect(wrap("abcdefgh 日本語", 3).every((line) => width(line) <= 3)).toBe(true);
  expect(wrap("日本", 1)).toEqual([]);
});

test("limits wide folders in the terminal table", () => {
  const lines = table([session({ folder: "界".repeat(40), title: "界".repeat(80) })], style);
  expect(lines.every((line) => width(line) <= 80)).toBe(true);
});

test("decodes keys, including sequences split between reads", () => {
  expect(decodeKeys("jk\r\u001b[A\u001bOB\u001b[5~\u001b[6~").keys).toEqual([
    "j",
    "k",
    "enter",
    "up",
    "down",
    "pageup",
    "pagedown",
  ]);
  expect(decodeKeys("\u0003\u001a").keys).toEqual(["ctrl-c", "ctrl-z"]);
  expect(decodeKeys("\u001b").keys).toEqual(["escape"]);
  const first = decodeKeys("j\u001b[5");
  expect(first).toEqual({ keys: ["j"], held: "\u001b[5" });
  expect(decodeKeys("~", first.held).keys).toEqual(["pageup"]);
  expect(decodeKeys("\u001b[1;5Cq").keys).toEqual(["q"]);
});

test("moves the selection and keeps it on the same session when rows reorder", () => {
  const state = keys(loaded(many(3)), "j");
  expect(state.selected).toBe("s1");
  expect(keys(state, "k", "k", "k").selected).toBe("s0");
  expect(keys(state, "pagedown").selected).toBe("s2");
  const reordered = withSessions(state, [session({ key: "new", status: "needs" }), ...many(3)], 2);
  expect(reordered.selected).toBe("s1");
});

test("selects the neighbor of a removed session and leaves its details", () => {
  const open = keys(loaded(many(3)), "j", "enter");
  expect(open.view).toBe("detail");
  const after = withSessions(open, [many(3)[0]!, many(3)[2]!], 2);
  expect(after).toMatchObject({ selected: "s2", view: "list" });
  expect(withSessions(after, [], 3)).toMatchObject({ selected: undefined, view: "list" });
});

test("filters by number, toggles help, and reports actions", () => {
  const state = loaded([session({ key: "a", status: "needs" }), session({ key: "b" })]);
  expect(visible(keys(state, "3")).map((s) => s.key)).toEqual(["b"]);
  expect(keys(state, "3").selected).toBe("b");
  expect(visible(keys(state, "3", "0"))).toHaveLength(2);
  expect(keys(state, "5", "enter").view).toBe("list");
  expect(keys(state, "?").view).toBe("help");
  expect(keys(state, "?", "escape").view).toBe("list");
  expect(press(state, "q", 5).action).toBe("quit");
  expect(press(state, "ctrl-c", 5).action).toBe("quit");
  expect(press(state, "r", 5).action).toBe("refresh");
  expect(press(state, "x", 5)).toEqual({ state });
});

test("never draws outside the terminal", () => {
  const hostile = "\u001b[2J\u009b31m‮evil\r\n界界界界界界界界界界界界界界界界界界界界";
  const sessions = [
    session({ key: "h", title: hostile, folder: hostile, needs: hostile, status: "needs" }),
    ...many(30),
  ];
  const states = [initialState(), loaded(sessions), keys(loaded(sessions), "enter"), keys(loaded(sessions), "?")];
  states.push({ ...loaded(sessions), error: hostile }, loaded([]));
  for (const state of states) {
    for (const columns of [1, 10, 25, 30, 45, 60, 80, 200]) {
      for (const rows of [1, 4, 5, 8, 24]) {
        const { lines } = render(state, { columns, rows }, style);
        expect(lines.length).toBeLessThanOrEqual(rows);
        for (const line of lines) {
          expect(width(line)).toBeLessThanOrEqual(columns);
          expect(line).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
        }
      }
    }
  }
});

test("drops the id and then the folder as the terminal narrows", () => {
  const state = loaded([session({ key: "abcd1234", folder: "acme-api", title: "Add rate limiting" })]);
  const heading = (columns: number) => render(state, { columns, rows: 8 }, style).lines[1];
  expect(heading(80)).toBe("  ID        STATUS    AGE  FOLDER    TITLE");
  // The folder shrinks to its minimum before the id goes.
  expect(heading(50)).toBe("  STATUS    AGE  FOLDER  TITLE");
  expect(heading(40)).toBe("  STATUS    AGE  TITLE");
  expect(render(state, { columns: 20, rows: 8 }, style).lines).toEqual(["terminal too small"]);
});

test("scrolls to keep the selection visible and counts what is hidden", () => {
  const size = { columns: 80, rows: 8 };
  let state = loaded(many(20));
  for (let i = 0; i < 7; i++) state = render(keys(state, "j"), size, style).state;
  const frame = render(state, size, style);
  expect(frame.page).toBe(5);
  expect(frame.lines.filter((line) => line.startsWith("> "))).toHaveLength(1);
  expect(frame.lines.at(-1)).toStartWith("3 above, 12 below");
  expect(frame.lines[0]).toContain("20 sessions: 20 recent");
});

test("keeps the filter and update time in the header as the terminal narrows", () => {
  const state = keys(loaded([...many(20), session({ key: "n", status: "needs" })]), "3");
  const header = (columns: number) => render(state, { columns, rows: 8 }, style).lines[0]!;
  expect(header(120)).toContain("0 working, 20 recent, 0 parked, 0 done");
  expect(header(100)).toContain("21 sessions: 1 needs, 20 recent   showing recent   updated ");
  expect(header(60)).toContain("21 sessions   showing recent   updated ");
  expect(header(45)).toStartWith("wtop   showing recent   updated ");
  for (const columns of [120, 100, 60, 45]) expect(header(columns)).toMatch(/updated \d\d:\d\d:\d\d$/);
});

test("uses no escape codes without color, and shows a failed update", () => {
  const state = loaded(many(2));
  expect(render(state, { columns: 80, rows: 8 }, style).lines.join("")).not.toContain("\u001b");
  expect(render(state, { columns: 80, rows: 8 }, { ...style, color: true }).lines.join("")).toContain("\u001b[");
  const failed = render({ ...state, error: "claude agents failed" }, { columns: 80, rows: 8 }, style);
  expect(failed.lines.at(-1)).toBe("not updating: claude agents failed");
});
