// Sending from the live view (`wtop --send`): the keys against a stand-in sender, and the real sender against a stand-in
// `claude`. Every id and folder here is invented; never copy real session data into this repository.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { createLedger } from "@/actions/ledger.ts";
import { liveSender } from "@/commands/live-send.ts";
import { top } from "@/commands/top.ts";
import type { ClosedSession } from "@/core/closed.ts";
import type { Listener } from "@/core/feed.ts";
import { defaultLayout } from "@/core/layout.ts";
import { type App, runView } from "@/tui/app.ts";
import { testTerminal } from "@/tui/draw.ts";
import type { Sender } from "@/tui/send.ts";
import { calls, createFake, type Fake } from "./fake-claude.ts";
import { session } from "./records.ts";
import { executable, ID, reset, sources, type World } from "./web-server.ts";

const settle = () => Bun.sleep(5);
const closed: ClosedSession = { key: "cccc", title: "Old audit", folder: "work", cwd: "/w", prs: [], resume: "" };
const sessions = [
  session({ key: "aaaa", title: "Working one", status: "working" }),
  session({ key: "dddd", title: "Finished one", status: "done" }),
];

/** A stand-in sender that records what it was asked, and never shows a message it was not given. */
function fakeSender(fail?: string) {
  const sent: { key: string; message: string }[] = [];
  const sender: Sender = {
    prepare: async (key, message) => {
      if (fail) throw new Error(fail);
      return {
        command: `claude --resume ${key} --bg -- '${message.slice(0, 5)}…'`,
        send: async () => (sent.push({ key, message }), { sent: true, said: "Sent. It continues in the background." }),
      };
    },
  };
  return { sender, sent };
}

function start(sender?: Sender) {
  let listener: Listener = () => {};
  let terminal!: ReturnType<typeof testTerminal>;
  const done = runView({
    color: false,
    matches: () => true,
    sender,
    start: (ui) => ((terminal = testTerminal(ui, 100, 16)), terminal.running),
    feed: { subscribe: (next) => ((listener = next), () => {}), refresh: () => {} },
  });
  listener({ sessions, closed: [closed] });
  const screen = () => terminal.screen().join("\n");
  const type = (text: string) => [...text].forEach((key) => terminal.press(key));
  const quit = () => (terminal.press("q"), done);
  return { terminal, screen, type, quit, done };
}

/** Moves the cursor to the row that shows `title`, opening each shut group on the way. */
function select(view: ReturnType<typeof start>, title: string) {
  for (let i = 0; i < 40; i++) {
    const at =
      view
        .screen()
        .split("\n")
        .find((line) => line.startsWith("›")) ?? "";
    if (at.includes(title)) return;
    if (/^› ▸ \S/.test(at)) view.terminal.press("l");
    view.terminal.press("j");
  }
  throw new Error(`no row shows ${title}`);
}

test("without --send, s says how to turn it on and sends nothing", async () => {
  const view = start();
  select(view, "Finished one");
  view.terminal.press("s");
  expect(view.screen()).toContain("start the view with `wtop --send`");
  expect(view.screen()).not.toContain("Message:");
  await view.quit();
});

test("s writes only to done and closed sessions, as the web view's send box", async () => {
  const view = start(fakeSender().sender);
  select(view, "Working one");
  view.terminal.press("s");
  expect(view.screen()).toContain("only done and closed sessions take a message here");
  await view.quit();
});

test("the message takes every key, Esc keeps the draft, Enter shows the command, and only y sends", async () => {
  const { sender, sent } = fakeSender();
  const view = start(sender);
  select(view, "Finished one");
  view.terminal.press("s");
  view.type("q/fix it");
  expect(view.screen()).toContain("Message: q/fix it▏");
  view.terminal.press("escape");
  expect(view.screen()).not.toContain("Message:");
  view.terminal.press("s");
  expect(view.screen()).toContain("Message: q/fix it▏"); // the draft was kept
  view.terminal.press("enter");
  await settle();
  expect(view.screen()).toContain("Send? claude --resume dddd --bg -- 'q/fix…' y sends, other keys cancel");
  view.terminal.press("n");
  await settle();
  expect(view.screen()).toContain("not sent");
  expect(sent).toEqual([]);
  view.terminal.press("s");
  view.terminal.press("enter");
  await settle();
  view.terminal.press("y");
  await settle();
  expect(sent).toEqual([{ key: "dddd", message: "q/fix it" }]);
  expect(view.screen()).toContain("Sent. It continues in the background.");
  expect(view.screen()).not.toContain("q/fix it"); // never shown in full afterwards
  view.terminal.press("s");
  expect(view.screen()).toContain("Message: ▏"); // a sent draft is gone
  view.terminal.press("q");
  expect(view.screen()).toContain("Message: q▏"); // q types while the field is open
  view.terminal.press("escape");
  await view.quit();
});

test("keys typed while a slow check runs never answer the question it ends in", async () => {
  const { sender, sent } = fakeSender();
  let release = () => {};
  const slow: Sender = {
    prepare: async (key, message) => (
      await new Promise<void>((done) => (release = done)),
      sender.prepare(key, message)
    ),
  };
  let opened = 0;
  let listener: Listener = () => {};
  let terminal!: ReturnType<typeof testTerminal>;
  const done = runView({
    color: false,
    matches: () => true,
    sender: slow,
    opener: { prepare: async () => ({ command: "wt.exe", open: async () => (opened++, "opened") }) },
    start: (ui) => ((terminal = testTerminal(ui, 100, 16)), terminal.running),
    feed: { subscribe: (next) => ((listener = next), () => {}), refresh: () => {} },
  });
  listener({ sessions, closed: [closed] });
  const view = { terminal, screen: () => terminal.screen().join("\n") } as ReturnType<typeof start>;
  select(view, "Finished one");
  terminal.press("s");
  for (const key of "first") terminal.press(key);
  terminal.press("enter");
  await settle();
  expect(view.screen()).toContain("checking…");
  for (const key of ["s", "o", "y", "y"]) terminal.press(key); // ignored: no second question, no answer
  release();
  await settle();
  expect(view.screen()).toContain("Send? claude --resume dddd");
  expect(sent).toEqual([]);
  expect(opened).toBe(0);
  terminal.press("y");
  await settle();
  expect(sent).toEqual([{ key: "dddd", message: "first" }]);
  terminal.press("q");
  await done;
});

test("a draft changed after sending is kept", async () => {
  let release = () => {};
  const sent: string[] = [];
  const slowSend: Sender = {
    prepare: async (_key, message) => ({
      command: "claude",
      send: async () => {
        await new Promise<void>((done) => (release = done));
        sent.push(message);
        return { sent: true, said: "Sent. It continues in the background." };
      },
    }),
  };
  const view = start(slowSend);
  select(view, "Finished one");
  view.terminal.press("s");
  view.type("one");
  view.terminal.press("enter");
  await settle();
  view.terminal.press("y");
  await settle();
  view.terminal.press("s"); // while it sends, write more
  view.type(" two");
  view.terminal.press("escape");
  release();
  await settle();
  expect(sent).toEqual(["one"]);
  view.terminal.press("s");
  expect(view.screen()).toContain("Message: one two▏");
  view.terminal.press("escape");
  await view.quit();
});

test("a closed row takes a message too, and a refusal is said, with nothing sent", async () => {
  const view = start(fakeSender("Claude Code lists this session as running").sender);
  select(view, "Old audit"); // in the closed group, which starts shut
  view.terminal.press("s");
  view.type("hello");
  view.terminal.press("enter");
  await settle();
  expect(view.screen()).toContain("not sent: Claude Code lists this session as running");
  await view.quit();
});

test("only `wtop --send` hands the live view a sender", async () => {
  const given: App[] = [];
  const environment = {
    interactive: () => true,
    collector: () => async () => [],
    arranger: () => async () => defaultLayout([]),
    closedCollector: () => async () => [],
    view: async (app: App) => void given.push(app),
  };
  const { sender } = fakeSender();
  await top([], environment, { sender });
  await top(["--send"], environment, { sender });
  expect(given.map((app) => app.sender)).toEqual([undefined, sender]);
});

describe_real();

/** The real sender, with every check `wtop web --send` makes, against a stand-in `claude`. */
function describe_real() {
  const world: World = { closed: [], active: [] };
  let fake: Fake;
  beforeAll(async () => (fake = await createFake()), 60_000);
  afterAll(() => fake.cleanup());
  beforeEach(async () => {
    Object.assign(world, { closed: [ID(1)], active: [] });
    await reset(fake);
  });
  const real = () =>
    liveSender({
      sources: sources(fake, world),
      ledger: createLedger(`${fake.dir}/state/sent`),
      executable: executable(fake),
    });

  test("shows the command with the start of the message, then sends the whole message in the session's folder", async () => {
    const message = `it's "quoted" $(touch pwned) and long enough to be cut in the preview`;
    const prepared = await real().prepare(ID(1), message);
    expect(prepared.command).toBe(`claude --resume ${ID(1)} --bg -- '${message.slice(0, 40)}…'  (in ${fake.work})`);
    expect(await calls(fake)).toEqual([]);
    expect(await prepared.send()).toEqual({ sent: true, said: "Sent. It continues in the background." });
    const [call, ...more] = await calls(fake);
    expect(more).toEqual([]);
    expect(call?.args).toEqual(["--resume", ID(1), "--bg", "--", message]);
    expect(realpathSync(call?.cwd ?? "")).toBe(realpathSync(fake.work));
  });

  test("checks again on y: a session that started meanwhile is refused, and nothing runs", async () => {
    const prepared = await real().prepare(ID(1), "hello");
    world.active = [ID(1)];
    expect(prepared.send()).rejects.toThrow("running");
    await settle();
    expect(await calls(fake)).toEqual([]);
  });

  test("refuses a second send within the cooldown", async () => {
    const sender = real();
    await (await sender.prepare(ID(1), "first")).send();
    expect(sender.prepare(ID(1), "second")).rejects.toThrow();
    await settle();
    expect((await calls(fake)).length).toBe(1);
  });
}
