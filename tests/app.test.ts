import { expect, spyOn, test } from "bun:test";
import { top } from "@/commands/top.ts";
import { report } from "@/core/diagnostics.ts";
import type { Listener, Update } from "@/core/feed.ts";
import { defaultLayout } from "@/core/layout.ts";
import type { Session } from "@/core/session.ts";
import { runView } from "@/tui/app.ts";
import { testTerminal } from "@/tui/draw.ts";
import type { Opener } from "@/tui/open.ts";
import { session } from "./records.ts";

/** Runs the view on a screen of its own, driven by the real `tui` loop with no terminal behind it. */
function start(matches: (s: Session) => boolean = () => true, opener?: Opener) {
  let listener: Listener = () => {};
  const feed = { subscribed: 0, refreshed: 0 };
  let terminal: ReturnType<typeof testTerminal> | undefined;
  const done = runView({
    color: false,
    matches,
    opener,
    start: (ui) => ((terminal = testTerminal(ui, 80, 12)), terminal.running),
    feed: {
      subscribe: (next: Listener) => ((listener = next), feed.subscribed++, () => feed.subscribed--),
      refresh: () => void feed.refreshed++,
    },
  });
  const screen = () => terminal!.screen().join("\n");
  return {
    feed,
    done,
    screen,
    press: (key: string) => terminal!.press(key),
    send: (update: Update) => listener(update),
  };
}

const sessions = [
  session({ key: "aaaa", title: "First", status: "needs", needs: "approve it" }),
  session({ key: "bbbb", title: "Second" }),
];

test("draws updates, answers keys, and stops listening on quit", async () => {
  const view = start();
  expect(view.screen()).toContain("loading");
  view.send({ sessions });
  expect(view.screen()).toContain("First");
  expect(view.screen()).toContain("Waiting on: approve it");
  view.press("enter");
  expect(view.screen()).toMatch(/Waiting on {8}approve it/);
  view.press("escape");
  view.press("r");
  expect(view.feed.refreshed).toBe(1);
  view.press("q");
  expect(await view.done).toBeUndefined();
  expect(view.feed.subscribed).toBe(0);
});

test("applies the command's filter, and Ctrl-C quits", async () => {
  const view = start((s) => s.key === "bbbb");
  view.send({ sessions });
  expect(view.screen()).toContain("1 session ·");
  expect(view.screen()).not.toContain("First");
  view.press("ctrl+c");
  await view.done;
  expect(view.feed.subscribed).toBe(0);
});

test("lists closed sessions in their own group", async () => {
  const view = start();
  const closed = [{ key: "cccc", title: "Old work", folder: "x", cwd: "/x", prs: [], resume: "claude --resume cccc" }];
  view.send({ sessions, closed });
  expect(view.screen()).toContain("◌ Closed (1)");
  view.press("q");
  await view.done;
});

test("fails if the first update does, and stops listening", async () => {
  const view = start();
  view.send({ error: "claude is not on your PATH" });
  await expect(view.done).rejects.toThrow("not on your PATH");
  expect(view.feed.subscribed).toBe(0);
});

test("keeps the last sessions when a later update fails, and shows warnings on screen", async () => {
  const errors = spyOn(console, "error").mockImplementation(() => {});
  const view = start();
  view.send({ sessions });
  view.send({ error: "temporary" });
  expect(view.screen()).toContain("First");
  expect(view.screen()).toContain("not updating: temporary");
  view.send({ sessions });
  report("wtop: cannot read a file");
  expect(view.screen()).toContain("cannot read a file");
  expect(errors).not.toHaveBeenCalled();
  view.press("q");
  await view.done;
  report("after");
  expect(errors).toHaveBeenCalledWith("after");
  errors.mockRestore();
});

test("prints once, in listing order, without a terminal", async () => {
  const write = spyOn(process.stdout, "write").mockImplementation(() => true);
  try {
    const collect = async () => [sessions[1]!, sessions[0]!];
    const arranger = () => async (found: Session[]) => defaultLayout(found);
    await top(["--status", "needs,recent"], {
      interactive: () => false,
      collector: () => collect,
      arranger,
      closedCollector: () => async () => [],
    });
    const printed = write.mock.calls.map((call) => String(call[0])).join("");
    expect(printed.indexOf("First")).toBeLessThan(printed.indexOf("Second"));
    expect(printed).not.toContain("approve it");
  } finally {
    write.mockRestore();
  }
});

const settle = () => Bun.sleep(5);

test("o shows the exact command in full, and opens the selected session only after y", async () => {
  const asked: string[] = [];
  let opened = 0;
  const command = `wt.exe -w new -d . -- claude --resume ${"0123456789".repeat(12)}`;
  const opener: Opener = {
    prepare: async (key) => (asked.push(key), { command, open: async () => (opened++, "opened in Fake Terminal") }),
  };
  const view = start(() => true, opener);
  view.send({ sessions });
  view.press("o");
  await settle();
  const asking = view.screen().split("\n");
  expect(asking.slice(-3).join(" ")).toContain(`Open in a new terminal? ${command.split(" ").slice(0, -1).join(" ")}`);
  expect(asking.slice(-3).join("")).toContain("0123456789".repeat(6));
  view.press("n");
  await settle();
  expect(view.screen()).toContain("not opened");
  expect(opened).toBe(0);
  for (const key of ["j", "j", "j", "o"]) view.press(key); // past the Working and Recent headings to Second
  await settle();
  view.press("y");
  await settle();
  expect(opened).toBe(1);
  expect(view.screen()).toContain("opened in Fake Terminal");
  expect(asked).toEqual(["aaaa", "bbbb"]);
  view.press("q");
  await view.done;
});

test("o says why a session cannot be opened, and does nothing without an opener", async () => {
  const opener: Opener = {
    prepare: async () => {
      throw new Error("session aaaa is already running (interactive) in /work/demo");
    },
  };
  const view = start(() => true, opener);
  view.send({ sessions });
  view.press("o");
  await settle();
  expect(view.screen()).toContain("not opened: session aaaa is already running");
  view.press("y"); // Nothing is waiting for an answer, so y does nothing.
  view.press("q");
  await view.done;
  const bare = start();
  bare.send({ sessions });
  bare.press("o");
  await settle();
  expect(bare.screen()).toContain("cannot open sessions");
  bare.press("q");
  await bare.done;
});

test("draws statuses in the web view's colors, and pull requests as links", () => {
  let terminal: ReturnType<typeof testTerminal> | undefined;
  const pr = { url: "https://example.com/pull/1", label: "#1 demo" };
  void runView({
    color: true,
    matches: () => true,
    start: (ui) => ((terminal = testTerminal(ui, 80, 12)), terminal.running),
    feed: {
      subscribe: (next: Listener) => (next({ sessions: [{ ...sessions[0]!, prs: [pr] }] }), () => {}),
      refresh: () => {},
    },
  });
  terminal!.press("enter");
  const lines = terminal!.screen();
  const at = (text: string) => {
    const y = lines.findIndex((line) => line.includes(text));
    return terminal!.cell(lines[y]!.indexOf(text), y);
  };
  expect(at("◆").fg).toBe("#ff8c00");
  expect(at("#1 demo").link).toBe(pr.url);
  terminal!.press("q");
});
