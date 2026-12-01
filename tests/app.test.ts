import { expect, spyOn, test } from "bun:test";
import { top } from "@/commands/top.ts";
import { report } from "@/core/diagnostics.ts";
import type { Listener, Update } from "@/core/feed.ts";
import { defaultLayout } from "@/core/layout.ts";
import type { Session } from "@/core/session.ts";
import { runView } from "@/tui/app.ts";
import type { Screen } from "@/tui/terminal.ts";
import { session } from "./records.ts";

function fakeScreen() {
  const events = { frames: [] as string[], closed: 0, suspended: 0 };
  let input: (chunk: string) => void = () => {};
  let signalled: (signal: NodeJS.Signals) => void = () => {};
  const screen: Screen = {
    size: () => ({ columns: 80, rows: 12 }),
    draw: (lines) => events.frames.push(lines.join("\n")),
    onInput: (listener) => (input = listener),
    onResize: () => {},
    onSignal: (listener) => (signalled = listener),
    suspend: () => events.suspended++,
    close: () => events.closed++,
  };
  return {
    screen,
    events,
    type: (text: string) => input(text),
    signal: (s: NodeJS.Signals) => signalled(s),
    last: () => events.frames.at(-1) ?? "",
  };
}

function start(matches: (s: Session) => boolean = () => true) {
  let listener: Listener = () => {};
  const feed = { subscribed: 0, refreshed: 0 };
  const terminal = fakeScreen();
  const done = runView({
    screen: terminal.screen,
    color: false,
    matches,
    feed: {
      subscribe: (next: Listener) => ((listener = next), feed.subscribed++, () => feed.subscribed--),
      refresh: () => void feed.refreshed++,
    },
  });
  return { ...terminal, feed, done, send: (update: Update) => listener(update) };
}

const sessions = [
  session({ key: "aaaa", title: "First", status: "needs", needs: "approve it" }),
  session({ key: "bbbb", title: "Second" }),
];

test("draws updates, answers keys, and restores everything on quit", async () => {
  const view = start();
  expect(view.last()).toContain("loading");
  view.send({ sessions });
  expect(view.last()).toContain("First");
  expect(view.last()).not.toContain("approve it");
  view.type("\r");
  expect(view.last()).toContain("Waiting on: approve it");
  view.type("\u001b");
  view.type("r");
  expect(view.feed.refreshed).toBe(1);
  view.type("\u001a");
  expect(view.events.suspended).toBe(1);
  view.type("q");
  expect(await view.done).toBeUndefined();
  expect(view.events.closed).toBe(1);
  expect(view.feed.subscribed).toBe(0);
});

test("applies the command's filter", async () => {
  const view = start((s) => s.key === "bbbb");
  view.send({ sessions });
  expect(view.last()).toContain("1 session:");
  expect(view.last()).not.toContain("First");
  view.type("\u0003");
  await view.done;
});

test("fails if the first update does, after restoring the terminal", async () => {
  const view = start();
  view.send({ error: "claude is not on your PATH" });
  await expect(view.done).rejects.toThrow("not on your PATH");
  expect(view.events.closed).toBe(1);
  expect(view.feed.subscribed).toBe(0);
});

test("keeps the last sessions when a later update fails, and shows warnings on screen", async () => {
  const errors = spyOn(console, "error").mockImplementation(() => {});
  const view = start();
  view.send({ sessions });
  view.send({ error: "temporary" });
  expect(view.last()).toContain("First");
  expect(view.last()).toContain("not updating: temporary");
  view.send({ sessions });
  report("wtop: cannot read a file");
  expect(view.last()).toContain("cannot read a file");
  expect(errors).not.toHaveBeenCalled();
  view.type("q");
  await view.done;
  report("after");
  expect(errors).toHaveBeenCalledWith("after");
  errors.mockRestore();
});

test("passes on the signal that ended it, except an interrupt", async () => {
  const stopped = start();
  stopped.signal("SIGTERM");
  expect(await stopped.done).toBe("SIGTERM");
  const interrupted = start();
  interrupted.signal("SIGINT");
  expect(await interrupted.done).toBeUndefined();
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
