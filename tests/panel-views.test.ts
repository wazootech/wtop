import { expect, spyOn, test } from "bun:test";
import { ls } from "@/commands/ls.ts";
import { UsageError } from "@/commands/options.ts";
import { createFeed, type Update } from "@/core/feed.ts";
import { customLayout, defaultLayout } from "@/core/layout.ts";
import { textLines } from "@/output/listing.ts";
import { width } from "@/output/width.ts";
import { render } from "@/tui/frame.ts";
import { initialState, press, type State, visible, withSessions } from "@/tui/state.ts";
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
const style = { tty: true, color: false, width: 80, now: 1000 };
const size = { columns: 80, rows: 12 };
const loaded = () => withSessions(initialState(), sessions, 1, layout);
const keys = (state: State, ...names: string[]) =>
  names.reduce((current, name) => press(current, name, 5).state, state);
const titles = (state: State) => visible(state).map((s) => s.title);

test("shows headings, hides collapsed rows, and moves across panels", () => {
  const lines = render(loaded(), size, style).lines;
  expect(lines[2]).toBe("[1] Mine (1)");
  expect(lines[4]).toBe("[2] Later (1)   hidden, press 2");
  expect(lines[5]).toBe("[3] Everything else (1)");
  expect(lines.at(-1)).toContain("1-9 panel");
  expect(titles(loaded())).toEqual(["Bravo", "Alpha"]);
  expect(keys(loaded(), "j").selected).toBe("aaaa");
});

test("shows one panel by number, including a collapsed one", () => {
  const later = keys(loaded(), "2");
  expect(titles(later)).toEqual(["Charlie"]);
  expect(render(later, size, style).lines[0]).toContain("showing Later");
  expect(keys(later, "9")).toEqual(later);
  expect(titles(keys(later, "0"))).toEqual(["Bravo", "Alpha"]);
  // The panel can disappear when the config changes.
  expect(withSessions(keys(loaded(), "3"), sessions, 2, defaultLayout([])).filter).toBe(3);
  const fewer = customLayout(specs.slice(0, 1), [["aaaa", "bbbb", "cccc"]], sessions);
  expect(withSessions(keys(loaded(), "3"), sessions, 2, fewer).filter).toBeUndefined();
});

test("keeps custom panels inside the terminal, whatever their names", () => {
  const hostile = "\u001b[2J‮界界界界界界界界界界界界界界界界界界界界界界界界";
  const odd = customLayout([{ name: hostile, where: "-" }], [["aaaa"]], sessions);
  for (const columns of [25, 40, 80]) {
    for (const rows of [5, 6, 20]) {
      for (const key of ["j", "1", "?"]) {
        const state = keys(withSessions(initialState(), sessions, 1, odd), key);
        const frame = render(state, { columns, rows }, style);
        expect(frame.lines.length).toBeLessThanOrEqual(rows);
        for (const line of frame.lines) {
          expect(width(line)).toBeLessThanOrEqual(columns);
          expect(line).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u);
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
