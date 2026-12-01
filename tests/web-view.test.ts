// Runs the web view's own script on made-up sessions and checks what it draws, and what the server sends it.
import { expect, test } from "bun:test";
import type { Listener } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";
import { session } from "./records.ts";
import { type FakeElement, runPage } from "./web-dom.ts";

const html = await Bun.file(`${import.meta.dir}/../src/web/index.html`).text();
const script = html.slice(html.indexOf("<script>") + "<script>".length, html.lastIndexOf("</script>"));

const closed = {
  key: "0000000c-aaaa-4bbb-8ccc-dddddddddddd",
  title: "Closed demo",
  folder: "alpha",
  cwd: "/work/alpha",
  lastActivity: Date.now() - 2 * 60 * 60 * 1000,
  prs: [],
  resume: "claude --resume 0000000c-aaaa-4bbb-8ccc-dddddddddddd",
  resumeIn: {
    posix: "cd -- '/work/alpha' && claude --resume 0000000c-aaaa-4bbb-8ccc-dddddddddddd",
    powershell: "Set-Location -LiteralPath '/work/alpha'; claude --resume 0000000c-aaaa-4bbb-8ccc-dddddddddddd",
  },
};

const groups = (board: FakeElement) => board.elements().filter((node) => node.className === "group");
const heading = (group: FakeElement) => group.all().find((node) => node.tag === "h2")?.textContent;

test("draws closed sessions in a last, collapsed group that never counts as needing you", () => {
  const page = runPage(script);
  const waiting = session({ key: "n1", title: "Waiting demo", status: "needs", waitingSince: Date.now() });
  page.send({ sessions: [waiting], closed: [closed] });
  const board = page.byId("board");
  const last = groups(board).at(-1);
  if (!last) throw new Error("no groups");
  expect(groups(board).map(heading)).toEqual([
    "◆ Needs you (1)",
    "◐ Working (0)",
    "● Recent (0)",
    "○ Parked (0)",
    "✓ Done (0)",
    "◌ Closed (1)",
  ]);
  expect(last.open).toBe(false);
  expect(page.document.title).toBe("(1) wtop");

  const row = last.all().find((node) => node.className === "session");
  const text = row?.firstElementChild?.textContent;
  expect(text).toContain("Closed demo");
  expect(text).toContain(`Resume: ${closed.resume}`);
  expect(text).toContain("alpha");
  expect(text).toContain("2h ago");
  const buttons = row
    ?.all()
    .filter((node) => node.tag === "button")
    .map((node) => node.textContent);
  expect(buttons).toEqual([
    `Copy for sh: ${closed.resumeIn.posix}`,
    `Copy for PowerShell: ${closed.resumeIn.powershell}`,
  ]);
});

test("searches closed sessions too, and offers their folders", () => {
  const page = runPage(script);
  page.send({ sessions: [session({ folder: "beta", title: "Live demo" })], closed: [closed] });
  const options = page
    .byId("folder")
    .elements()
    .map((node) => node.textContent);
  expect(options).toEqual(["All folders", "alpha", "beta"]);
  const search = page.byId("search");
  search.value = "closed demo";
  search.dispatch("input");
  const board = page.byId("board");
  expect(board.all().filter((node) => node.className === "session")).toHaveLength(1);
  expect(groups(board).at(-1)?.textContent).toContain("Closed demo");
});

test("shows an empty closed group when there are no closed sessions", () => {
  const page = runPage(script);
  page.send({ sessions: [] });
  const last = groups(page.byId("board")).at(-1);
  expect(last?.textContent).toContain("Closed (0)");
  expect(last?.textContent).toContain("No session was closed in the last 30 days.");
});

test("the server streams closed sessions next to the others", async () => {
  const closed = [{ key: "k1", folder: "alpha", cwd: "/work/alpha", prs: [], resume: "claude --resume k1" }];
  const feed = { subscribe: (next: Listener) => (next({ sessions: [], closed }), () => {}) };
  const server = serve(feed, 0);
  const url = `http://127.0.0.1:${server.port}`;
  try {
    const reader = (await fetch(`${url}/api/stream`)).body?.getReader();
    const first = new TextDecoder().decode((await reader?.read())?.value);
    expect(JSON.parse(first.replace(/^data: /, ""))).toEqual({ sessions: [], closed });
    await reader?.cancel();
  } finally {
    server.stop(true);
  }
});
