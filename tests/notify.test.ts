import { expect, test } from "bun:test";
import type { Listener } from "@/core/feed.ts";
import { type Announcement, createAnnouncer } from "@/tui/announce.ts";
import { runView } from "@/tui/app.ts";
import { testTerminal } from "@/tui/draw.ts";
import { notification, showsOsc9 } from "@/tui/notify.ts";
import { session } from "./records.ts";

const waiting = (key: string, needs?: string) => session({ key, title: `Task ${key}`, status: "needs", needs });

test("announces like the web view: quiet at first, then each new wait and each new ask", () => {
  const announce = createAnnouncer();
  expect(announce([waiting("a", "approve a")])).toEqual([]); // already waiting when the view opened
  expect(announce([waiting("a", "approve a")])).toEqual([]);
  expect(announce([waiting("a", "approve a"), waiting("b")])).toEqual([{ title: "Task b", folder: "demo", ask: "" }]);
  expect(announce([waiting("a", "approve a again"), waiting("b")]).map((x) => x.ask)).toEqual(["approve a again"]);
  // A session that waited without saying what for stays quiet when it later says.
  expect(announce([waiting("a", "approve a again"), waiting("b", "now it says")])).toEqual([]);
  // A session that stops waiting and starts again is new again.
  expect(announce([waiting("a", "approve a again")])).toEqual([]);
  expect(announce([waiting("a", "approve a again"), waiting("b", "back")]).map((x) => x.ask)).toEqual(["back"]);
  expect(announce([session({ key: "c", status: "working" })])).toEqual([]);
});

test("sends a desktop notification only to terminals known to show one", () => {
  expect(showsOsc9({ TERM_PROGRAM: "iTerm.app" })).toBe(true);
  expect(showsOsc9({ TERM_PROGRAM: "WezTerm" })).toBe(true);
  expect(showsOsc9({ TERM_PROGRAM: "ghostty" })).toBe(true);
  expect(showsOsc9({ TERM: "xterm-kitty" })).toBe(true);
  expect(showsOsc9({ WT_SESSION: "1" })).toBe(false); // Windows Terminal
  expect(showsOsc9({ TERM_PROGRAM: "vscode" })).toBe(false);
  expect(showsOsc9({ TERM_PROGRAM: "iTerm.app", TMUX: "/tmp/tmux" })).toBe(false);
  expect(showsOsc9({ TERM: "xterm-kitty", STY: "1.pts" })).toBe(false);
});

test("rings the bell, and keeps the notification text plain, short, and never a command", () => {
  const plainOne: Announcement = { title: "Fix tests", folder: "api", ask: "Allow Bash?" };
  expect(notification(plainOne, false)).toBe("\u0007");
  expect(notification(plainOne, true)).toBe("\u0007\u001b]9;wtop: Needs you: Fix tests · api · Allow Bash?\u0007");
  const hostile: Announcement = { title: "4;0;\u001b]52;c;evil\u0007", folder: "‮x", ask: "a".repeat(500) };
  const sent = notification(hostile, true);
  const text = sent.slice("\u0007\u001b]9;".length, -1);
  expect(text).toStartWith("wtop: ");
  expect(text).not.toMatch(/[\p{Cc}\p{Bidi_Control};]/u);
  expect(text.length).toBeLessThanOrEqual(200);
  expect(notification({ ...plainOne, ask: "" }, true)).toContain("waiting for your input");
});

test("the live view notifies for sessions it shows, and only after the first update", () => {
  const told: Announcement[] = [];
  let send: Listener = () => {};
  let terminal: ReturnType<typeof testTerminal> | undefined;
  const done = runView({
    color: false,
    matches: (s) => s.folder !== "hidden",
    notify: (a) => told.push(a),
    start: (ui) => ((terminal = testTerminal(ui, 80, 12)), terminal.running),
    feed: { subscribe: (next) => ((send = next), () => {}), refresh: () => {} },
  });
  send({ sessions: [waiting("a", "first")] });
  send({ sessions: [waiting("a", "first"), waiting("b", "second"), { ...waiting("c", "x"), folder: "hidden" }] });
  expect(told.map((a) => a.ask)).toEqual(["second"]);
  terminal!.press("q");
  return done;
});
