import { expect, test } from "bun:test";
import type { ClosedSession } from "@/core/closed.ts";
import { lineText, lineWidth } from "@/tui/lines.ts";
import { press } from "@/tui/press.ts";
import { screen } from "@/tui/screen.ts";
import { initialState, type State, selectedKey, stops, withSessions } from "@/tui/state.ts";
import { session } from "./records.ts";

const NOW = 100_000_000;
const sessions = [
  session({ key: "a", title: "Fix flaky test", folder: "api", status: "needs", needs: "Allow Bash?" }),
  session({ key: "b", title: "Release notes", folder: "docs", status: "working", currentStep: "Reading CHANGELOG" }),
  session({
    key: "c",
    title: "Board fields",
    folder: "console",
    nextStep: "open the PR",
    problem: { kind: "error", text: "rate limited" },
  }),
];
const closed: ClosedSession[] = [
  { key: "z", title: "Old audit", folder: "workspace", cwd: "/w", prs: [], resume: "claude --resume zzzz" },
];
const loaded = () => withSessions(initialState(), { sessions, closed }, 1);
const keys = (state: State, ...names: string[]) => names.reduce((s, name) => press(s, name, 5).state, state);
const type = (state: State, text: string) => keys(state, "/", ...Array.from(text));
const rows = (state: State) => stops(state).filter((stop) => stop.startsWith("s:"));
const text = (state: State, columns = 100, height = 20) =>
  screen(state, { columns, rows: height }, NOW).lines.map(lineText);

test("/ searches the same fields as the web view, case-insensitively, as you type", () => {
  expect(rows(type(loaded(), "FLAKY"))).toEqual(["s:a"]);
  expect(rows(type(loaded(), "changelog"))).toEqual(["s:b"]); // current step
  expect(rows(type(loaded(), "rate lim"))).toEqual(["s:c"]); // problem text
  expect(rows(type(loaded(), "docs"))).toEqual(["s:b"]); // folder
  // Closed rows match on title, folder, and resume command. Their group is shut by default.
  expect(type(loaded(), "zzzz").filters.query).toBe("zzzz");
  expect(rows({ ...type(loaded(), "zzzz"), groups: { closed: true } })).toEqual(["s:z"]);
});

test("the search field takes letters, so q and j type instead of acting", () => {
  const searching = type(loaded(), "qj");
  expect(searching.filters.query).toBe("qj");
  expect(press(searching, "q", 5).action).toBeUndefined();
  expect(keys(searching, "backspace").filters.query).toBe("q");
  expect(keys(type(loaded(), "日本"), "backspace").filters.query).toBe("日");
  // The arrows still move while typing.
  expect(keys(type(loaded(), "e"), "down").cursor).not.toBe(type(loaded(), "e").cursor);
});

test("Enter keeps the search and gives the keys back; Esc clears it; 0 clears everything", () => {
  const kept = keys(type(loaded(), "release"), "enter");
  expect(kept).toMatchObject({ searching: false, filters: { query: "release" } });
  expect(press(kept, "q", 5).action).toBe("quit");
  expect(text(kept)[0]).toContain('search "release"');
  expect(keys(type(loaded(), "release"), "escape")).toMatchObject({ searching: false, filters: { query: "" } });
  const both = keys(kept, "f", "j", "enter");
  expect(both.filters.folder).toBe("api");
  expect(keys(both, "0").filters).toEqual({ query: "" });
});

test("the cursor moves to the first matching row, and a search that matches nothing says so", () => {
  expect(selectedKey(type(loaded(), "release"))).toBe("b");
  const none = keys(type(loaded(), "nothing like this"), "enter");
  const lines = text(none);
  expect(lines[1]).toBe("  No session matches the search and folder filter.");
  expect(lines.join("\n")).not.toContain("No session is waiting on you."); // empty groups stay quiet while filtering
  expect(lines).toContain("› ▾ ◆ Needs you (0)  oldest first"); // with no rows, the cursor is on the first heading
});

test("f lists the folders and shows one; Esc leaves the filter as it was", () => {
  const picking = keys(loaded(), "f");
  expect(text(picking).slice(1, 8)).toEqual([
    "Show one folder:",
    "› All folders",
    "  api",
    "  console",
    "  docs",
    "  workspace",
    "",
  ]);
  const docs = keys(picking, "j", "j", "j", "enter");
  expect(docs.filters.folder).toBe("docs");
  expect(rows(docs)).toEqual(["s:b"]);
  expect(text(docs)[0]).toContain("folder docs");
  expect(keys(docs, "f", "k", "escape").filters.folder).toBe("docs");
  expect(keys(docs, "f", "k", "k", "k", "k", "enter").filters.folder).toBeUndefined();
});

test("v puts each headline on a line of its own", () => {
  const compact = text(loaded());
  const comfortable = text(keys(loaded(), "v"));
  const row = compact.find((line) => line.includes("Fix flaky test"))!;
  expect(row).toContain("Waiting on: Allow Bash?");
  const at = comfortable.findIndex((line) => line.includes("Fix flaky test"));
  expect(comfortable[at]).not.toContain("Waiting on");
  expect(comfortable[at + 1]).toBe("      Waiting on: Allow Bash?");
  expect(keys(loaded(), "v", "v").density).toBe("compact");
});

test("never draws outside the terminal while searching or choosing a folder", () => {
  const hostile = "\u001b[2J‮界界界界界界界界界界界界界界界界界界界界\r\n";
  const odd = withSessions(initialState(), { sessions: [session({ key: "h", folder: hostile, title: hostile })] }, 1);
  const states = [
    type(odd, hostile),
    keys(odd, "f"),
    keys(odd, "f", "j"),
    keys(type(odd, "x"), "enter"),
    keys(odd, "v"),
  ];
  for (const state of states) {
    for (const columns of [30, 45, 80]) {
      for (const height of [5, 8, 24]) {
        for (const line of screen(state, { columns, rows: height }, NOW).lines) {
          expect(lineWidth(line)).toBeLessThanOrEqual(columns);
          expect(lineText(line)).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
        }
      }
    }
  }
});
