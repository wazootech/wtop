import { expect, spyOn, test } from "bun:test";
import { ls } from "@/commands/ls.ts";
import { UsageError } from "@/commands/options.ts";
import { createFeed, type Update } from "@/core/feed.ts";
import { customLayout, defaultLayout } from "@/core/layout.ts";
import { textLines } from "@/output/listing.ts";
import { lineText, lineWidth } from "@/tui/lines.ts";
import { press } from "@/tui/press.ts";
import { screen } from "@/tui/screen.ts";
import { initialState, selectedKey, type State, stops, withSessions } from "@/tui/state.ts";
import { session } from "./records.ts";

const sessions = [
  session({ key: "aaaa", title: "Alpha", lastActivity: 3 }),
  session({ key: "bbbb", title: "Bravo", lastActivity: 2 }),
  session({ key: "cccc", title: "Charlie", lastActivity: 1 }),
];
const specs = [
  { name: "Mine", where: "-" },
  { name: "Later", where: "-", collapsed: true },
];
const layout = customLayout(specs, [["bbbb"], ["cccc"]], sessions);
const size = { columns: 80, rows: 12 };
const style = { tty: true, color: false, width: 80, now: 1000 };
const loaded = () => withSessions(initialState(), { sessions, layout }, 1);
const keys = (state: State, ...names: string[]) =>
  names.reduce((current, name) => press(current, name, 5).state, state);
const text = (state: State) => screen(state, size, 1000).lines.map(lineText);
const rows = (state: State) => stops(state).filter((stop) => stop.startsWith("s:"));

test("shows headings, hides collapsed rows, shows each row's status, and moves across panels", () => {
  const lines = text(loaded());
  expect(lines[1]).toBe("  ▾ [1] Mine (1)");
  expect(lines[2]).toStartWith("›   ▸ recent    Bravo");
  expect(lines[3]).toBe("  ▸ [2] Later (1)");
  expect(lines[4]).toBe("  ▾ [3] Everything else (1)");
  expect(lines.at(-1)).toContain("1-9 panel");
  expect(rows(loaded())).toEqual(["s:bbbb", "s:aaaa"]);
  expect(selectedKey(keys(loaded(), "j", "j", "j"))).toBe("aaaa");
});

test("shows one panel by number, including a collapsed one", () => {
  const later = keys(loaded(), "2");
  expect(rows(later)).toEqual(["s:cccc"]);
  expect(text(later)[0]).toContain("showing Later");
  expect(keys(later, "9")).toEqual(later);
  expect(rows(keys(later, "0"))).toEqual(["s:bbbb", "s:aaaa"]);
  // The panel can disappear when the config changes.
  const again = (state: State, next: typeof layout) => withSessions(state, { sessions, layout: next }, 2);
  expect(again(keys(loaded(), "3"), defaultLayout([])).filter).toBe(3);
  const fewer = customLayout(specs.slice(0, 1), [["aaaa", "bbbb", "cccc"]], sessions);
  expect(again(keys(loaded(), "3"), fewer).filter).toBeUndefined();
});

test("keeps custom panels inside the terminal, whatever their names", () => {
  const hostile = "[2J‮界界界界界界界界界界界界界界界界界界界界界界界界";
  const odd = customLayout([{ name: hostile, where: "-" }], [["aaaa"]], sessions);
  for (const columns of [25, 40, 80]) {
    for (const height of [5, 6, 20]) {
      for (const key of ["j", "1", "?", "enter"]) {
        const state = keys(withSessions(initialState(), { sessions, layout: odd }, 1), key);
        const drawn = screen(state, { columns, rows: height }, 1000);
        expect(drawn.lines.length).toBeLessThanOrEqual(height);
        for (const line of drawn.lines) {
          expect(lineWidth(line)).toBeLessThanOrEqual(columns);
          expect(lineText(line)).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
        }
      }
    }
  }
});

test("lists every row when piped, and collapses only in a terminal", () => {
  const listing = { sessions, layout };
  expect(textLines(listing, { ...style, tty: false }).map((line) => line.split("\t")[0])).toEqual([
    "bbbb",
    "cccc",
    "aaaa",
  ]);
  const shown = textLines(listing, style);
  expect(shown[1]).toBe("Mine (1)");
  expect(shown[3]).toBe("Later (1)   hidden, use --panel");
  expect(shown.join("\n")).not.toContain("Charlie");
  expect(textLines({ ...listing, only: layout.panels[1] }, style).join("\n")).toContain("Charlie");
});

test("ls shows one panel, after the filters", async () => {
  const write = spyOn(process.stdout, "write").mockImplementation(() => true);
  const environment = {
    interactive: () => false,
    collector: () => async () => sessions,
    arranger: () => async () => layout,
    closedCollector: () => async () => [],
  };
  try {
    await ls(["--panel", "mine", "--json"], environment);
    const printed = write.mock.calls.map((call) => String(call[0])).join("");
    expect(JSON.parse(printed)).toMatchObject({ id: "bbbb", panel: "Mine" });
    expect(ls(["--panel", "nope"], environment)).rejects.toThrow(UsageError);
  } finally {
    write.mockRestore();
  }
});

test("a feed reports a panel failure as an error", async () => {
  const fail = async () => {
    throw new Error("invalid config");
  };
  const feed = createFeed("/nowhere-for-wtop", async () => sessions, fail);
  const errors = spyOn(console, "error").mockImplementation(() => {});
  let stop = () => {};
  const update = await new Promise<Update>((resolve) => (stop = feed.subscribe(resolve)));
  stop();
  errors.mockRestore();
  expect(update).toEqual({ error: "invalid config" });
});
