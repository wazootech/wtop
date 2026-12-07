import { expect, test } from "bun:test";
import type { ClosedSession } from "@/core/closed.ts";
import type { Session } from "@/core/session.ts";
import { table } from "@/output/text.ts";
import { cut, width, wrap } from "@/output/width.ts";
import { lineText, lineWidth } from "@/tui/lines.ts";
import { press } from "@/tui/press.ts";
import { screen } from "@/tui/screen.ts";
import { initialState, type State, selectedKey, stops, withSessions } from "@/tui/state.ts";
import { blocks, headline } from "@/tui/summary.ts";
import { session } from "./records.ts";

const NOW = 100_000_000;
const many = (count: number): Session[] =>
  Array.from({ length: count }, (_, i) => session({ key: `s${i}`, title: `Task ${i}`, lastActivity: NOW - i * 1000 }));
const loaded = (sessions: Session[], closed: ClosedSession[] = []) =>
  withSessions(initialState(), { sessions, closed }, 1);
const keys = (state: State, ...names: string[]) =>
  names.reduce((current, name) => press(current, name, 5).state, state);
const text = (state: State, columns = 100, rows = 20) => screen(state, { columns, rows }, NOW).lines.map(lineText);

const closedSession: ClosedSession = {
  key: "cccc1111",
  title: "Audit worktrees",
  folder: "workspace",
  cwd: "/work/workspace",
  lastActivity: NOW - 3 * 86_400_000,
  prs: [],
  resume: "claude --resume cccc1111",
  resumeIn: { posix: "cd /work/workspace && claude --resume cccc1111", powershell: "Set-Location ...; claude" },
};

test("fits text by terminal columns, keeping characters whole", () => {
  expect(cut("日本語テキスト", 7)).toBe("日本語…");
  expect(cut("short", 10)).toBe("short");
  expect(cut("a👨‍👩‍👧b", 3)).toBe("a…");
  expect(wrap("alpha beta gamma", 10)).toEqual(["alpha beta", "gamma"]);
  expect(wrap("abcdefgh 日本語", 3).every((line) => width(line) <= 3)).toBe(true);
  expect(wrap("日本", 1)).toEqual([]);
});

test("limits wide folders in the terminal table", () => {
  const lines = table([session({ folder: "界".repeat(40), title: "界".repeat(80) })], {
    tty: true,
    color: false,
    width: 80,
    now: NOW,
  });
  expect(lines.every((line) => width(line) <= 80)).toBe(true);
});

test("groups sessions like the web view, with the same marks, hints, and open groups", () => {
  const state = loaded(
    [session({ key: "n", title: "Waiting one", status: "needs", needs: "approve it" }), ...many(2)],
    [closedSession],
  );
  const lines = text(state);
  expect(lines[1]).toBe("  ▾ ◆ Needs you (1)  oldest first");
  expect(lines[2]).toStartWith("›   ▸ Waiting one");
  expect(lines[2]).toContain("Waiting on: approve it");
  expect(lines).toContain("  ▾ ◐ Working (0)");
  expect(lines).toContain("      No session is running a turn.");
  expect(lines).toContain("  ▸ ○ Parked (0)  idle for over a day");
  expect(lines).toContain("  ▸ ◌ Closed (1)  last 30 days, resume in a terminal");
});

test("moves between headings and rows, and keeps the cursor on the same session when rows reorder", () => {
  const state = loaded(many(3));
  expect(selectedKey(state)).toBe("s0");
  expect(selectedKey(keys(state, "j"))).toBe("s1");
  expect(keys(state, "k").cursor).toBe("g:recent");
  expect(keys(state, "k", "k", "k").cursor).toBe("g:needs");
  expect(keys(state, "pagedown").cursor).toBe("g:closed");
  const moved = keys(state, "j");
  const reordered = withSessions(moved, { sessions: [session({ key: "new", status: "needs" }), ...many(3)] }, 2);
  expect(selectedKey(reordered)).toBe("s1");
  // A removed session hands the cursor to its neighbor.
  expect(selectedKey(withSessions(moved, { sessions: [many(3)[0]!, many(3)[2]!] }, 2))).toBe("s2");
});

test("opens and closes rows and groups in place", () => {
  const state = loaded([
    session({ key: "a", title: "Alpha", status: "needs", needs: "approve it", recap: "did work" }),
  ]);
  const open = keys(state, "enter");
  expect(open.open).toEqual(["a"]);
  const lines = text(open);
  expect(lines[2]).not.toContain("Waiting on:");
  expect(lines[3]).toMatch(/^ {6}Waiting on {8}approve it$/);
  expect(lines[4]).toMatch(/^ {6}Recap {13}did work$/);
  expect(keys(open, "escape").open).toEqual([]);
  expect(keys(open, "enter").open).toEqual([]);
  // Left on a closed row closes its group and moves to the heading.
  const folded = keys(state, "left");
  expect(folded).toMatchObject({ cursor: "g:needs", groups: { needs: false } });
  expect(stops(folded)).not.toContain("s:a");
  expect(keys(folded, "l").groups.needs).toBe(true);
  expect(keys(state, "j", "enter").groups.working).toBe(false);
});

test("says what a row is waiting on or doing, with a problem first, and never repeats text", () => {
  const failed = session({ status: "recent", nextStep: "rerun", problem: { kind: "error", text: "boom" } });
  expect(lineText(headline(failed))).toBe("✕ Error Next step: rerun");
  const interrupted = session({ problem: { kind: "interrupted" }, lastReply: "half" });
  expect(lineText(headline(interrupted))).toBe("✕ Interrupted Last reply: half");
  const same = session({ status: "needs", needs: "same", nextStep: "same", recap: "r", lastReply: "reply" });
  expect(blocks(same).map((b) => b.label)).toEqual(["Waiting on", "Recap"]);
  expect(blocks(session({ status: "working", problem: { kind: "error" } }))).toEqual([]);
});

test("shows a closed session's resume command, and both shells' commands when opened", () => {
  const state = keys({ ...loaded([], [closedSession]), cursor: "g:closed" }, "enter");
  const before = text(state);
  expect(before.find((line) => line.includes("Closed"))).toStartWith("› ▾ ◌ Closed (1)");
  const opened = text(keys(state, "j", "enter"));
  const row = opened.find((line) => line.includes("Audit worktrees")) ?? "";
  expect(row).toContain("3d ago");
  expect(opened.join("\n")).toContain("closed · terminal · run from /work/workspace");
  expect(opened.join("\n")).toContain("cd /work/workspace && claude --resume cccc1111");
});

test("filters by number, toggles help, and reports actions", () => {
  const state = loaded([session({ key: "a", status: "needs" }), session({ key: "b" })]);
  expect(stops(keys(state, "3"))).toEqual(["g:recent", "s:b"]);
  expect(selectedKey(keys(state, "3"))).toBe("b");
  expect(stops(keys(state, "3", "0"))).toContain("s:a");
  expect(keys(state, "?").help).toBe(true);
  expect(keys(state, "?", "escape").help).toBe(false);
  expect(press(state, "q", 5).action).toBe("quit");
  expect(press(state, "r", 5).action).toBe("refresh");
  expect(press(state, "o", 5).action).toBe("open");
  expect(press(state, "x", 5)).toEqual({ state });
});

test("never draws outside the terminal", () => {
  const hostile = "\u001b[2J\u009b31m‮evil\r\n界界界界界界界界界界界界界界界界界界界界";
  const sessions = [
    session({ key: "h", title: hostile, folder: hostile, needs: hostile, recap: hostile, status: "needs" }),
    ...many(30),
  ];
  const odd = { ...closedSession, title: hostile, resume: hostile, cwd: hostile };
  const full = loaded(sessions, [odd]);
  const states = [initialState(), full, keys(full, "enter"), keys(full, "?"), { ...full, error: hostile }];
  states.push(keys(full, "G", "end", "pagedown", "pagedown", "pagedown", "enter"), loaded([]));
  for (const state of states) {
    for (const columns of [1, 10, 29, 30, 45, 60, 80, 200]) {
      for (const rows of [1, 4, 5, 8, 24]) {
        const { lines } = screen(state, { columns, rows }, NOW);
        expect(lines.length).toBeLessThanOrEqual(rows);
        for (const line of lines) {
          expect(lineWidth(line)).toBeLessThanOrEqual(columns);
          expect(lineText(line)).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
        }
      }
    }
  }
});

test("drops the headline and then the folder as the terminal narrows", () => {
  const state = loaded([session({ key: "a", folder: "acme-api", title: "Add rate limiting", nextStep: "open PR" })]);
  const row = (columns: number) => text(state, columns).find((line) => line.includes("Add rate"))!;
  expect(row(100)).toContain("Next step: open PR");
  expect(row(100)).toContain("acme-api");
  expect(row(60)).not.toContain("Next step");
  expect(row(60)).toContain("acme-api");
  expect(row(36)).not.toContain("acme-api");
  expect(row(36)).toEndWith("no activity");
  expect(text(state, 20)).toEqual(["terminal too small"]);
});

test("scrolls to keep the cursor and its open row visible, and counts what is hidden", () => {
  const size = { columns: 80, rows: 8 };
  let state = loaded(many(20));
  for (let i = 0; i < 9; i++) state = screen(keys(state, "j"), size, NOW).state;
  const drawn = screen(state, size, NOW);
  expect(drawn.page).toBe(6);
  expect(drawn.lines.map(lineText).filter((line) => line.startsWith("›"))).toHaveLength(1);
  expect(lineText(drawn.lines.at(-1)!)).toMatch(/^\d+ above, \d+ below   j\/k move/);
  expect(lineText(drawn.lines[0]!)).toContain("20 sessions");
  const opened = screen(keys(state, "enter"), size, NOW);
  expect(opened.lines.map(lineText).join("\n")).toContain("s9 · demo");
});

test("keeps the filter and update time in the header as the terminal narrows", () => {
  const state = keys(loaded([...many(20), session({ key: "n", status: "needs" })]), "3");
  const header = (columns: number) => text(state, columns)[0]!;
  expect(header(100)).toContain("21 sessions · 1 needs you · showing Recent · updated ");
  expect(header(60)).toContain("21 sessions · showing Recent · updated ");
  expect(header(40)).toStartWith("wtop   showing Recent · updated ");
  for (const columns of [100, 60, 40]) expect(header(columns)).toMatch(/updated \d\d:\d\d:\d\d$/);
});

test("shows a failed update, a notice, and a config problem in the footer", () => {
  const state = loaded(many(2));
  expect(text({ ...state, error: "claude agents failed" }).at(-1)).toBe("not updating: claude agents failed");
  expect(text({ ...state, notice: "opened" }).at(-1)).toBe("opened");
  const broken = { ...state, layout: { ...state.layout!, error: "bad config" } };
  expect(text(broken).at(-1)).toBe("Using the default panels. bad config");
});
