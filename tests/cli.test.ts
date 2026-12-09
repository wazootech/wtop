import { expect, test } from "bun:test";
import { filterBy, UsageError } from "@/commands/options.ts";
import { findSession } from "@/commands/show.ts";
import { changeLine, follow } from "@/commands/watch.ts";
import type { Listener, Update } from "@/core/feed.ts";
import { describe as details } from "@/output/detail.ts";
import { toRecord } from "@/output/json.ts";
import { plain, table } from "@/output/text.ts";
import { serve } from "@/web/server.ts";
import { session } from "./records.ts";

const secret = "private conversation text";
const talkative = session({
  needs: secret,
  nextStep: secret,
  recap: secret,
  lastPrompt: secret,
  lastReply: secret,
  currentStep: secret,
  detail: secret,
  problem: { kind: "error", text: secret },
});
const style = { tty: false, color: false, width: 80, now: 0 };

function run(...args: string[]) {
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../src/cli.ts`, ...args]);
  return { code: child.exitCode, out: child.stdout.toString(), err: child.stderr.toString() };
}

test("leaves conversation text out of JSON unless asked", () => {
  expect(JSON.stringify(toRecord(talkative, false))).not.toContain(secret);
  expect(toRecord(talkative, false)).toMatchObject({ v: 1, status: "recent", problem: "error" });
  expect(toRecord(talkative, true).messages?.lastReply).toBe(secret);
});

test("prints tab-separated lines without conversation text when piped", () => {
  const [row] = table([{ ...talkative, title: "Tab\there\u001b[31m" }], style);
  expect(row?.split("\t")).toEqual(["aaaaaaaa", "recent", "", "demo", "Tab here [31m"]);
  expect(table([], style)).toEqual([]);
});

test("strips terminal control characters from session text", () => {
  expect(plain("a\u001b]0;x\u0007b\r\nc")).toBe("a ]0;x b c");
  expect(details(session({ recap: "\u001b[2Jhi" }), 0).join("\n")).not.toContain("\u001b");
});

test("strips direction marks but keeps joined emoji", () => {
  const marks = "؜‎‏‪‫‬‭‮⁦⁧⁨⁩";
  expect(plain(`report${marks}fdp.exe`)).toBe("reportfdp.exe");
  const family = "\u{1f468}‍\u{1f469}‍\u{1f467}";
  expect(plain(family)).toBe(family);
  const [row] = table([session({ title: "a‮b", folder: "c⁧d" })], style);
  expect(row).toEndWith("\tcd\tab");
});

test("filters by status and folder, and rejects unknown statuses", () => {
  expect(filterBy({ status: ["needs,recent"] })(session())).toBe(true);
  expect(filterBy({ status: ["needs"] })(session())).toBe(false);
  expect(filterBy({ folder: "other" })(session())).toBe(false);
  expect(() => filterBy({ status: ["asleep"] })).toThrow(UsageError);
});

test("finds a session by id prefix or name, and refuses an ambiguous one", () => {
  const sessions = [session({ key: "ab-1", name: "one" }), session({ key: "ab-2", name: "two" })];
  expect(findSession(sessions, "two").key).toBe("ab-2");
  expect(findSession(sessions, "ab-1").name).toBe("one");
  expect(() => findSession(sessions, "ab")).toThrow("more than one");
  expect(() => findSession(sessions, "zz")).toThrow("no session");
});

test("watch reports only changes after the first update", () => {
  let listener: Listener = () => {};
  const feed = { subscribe: (next: Listener) => ((listener = next), () => {}) };
  const seen: string[] = [];
  follow(feed, false, (changes) => seen.push(...changes.map((change) => changeLine(change, style))));
  const send = (update: Update) => listener(update);
  send({ sessions: [session()] });
  send({ sessions: [session({ status: "needs" })] });
  expect(seen).toHaveLength(1);
  expect(seen[0]).toContain("needs");
  expect(seen[0]).toContain("(was recent)");
});

test("watch fails when the first update does", async () => {
  const feed = { subscribe: (next: Listener) => (queueMicrotask(() => next({ error: "boom" })), () => {}) };
  expect(follow(feed, false, () => {})).rejects.toThrow("boom");
});

test("uses exit codes and keeps errors off stdout", () => {
  expect(run("--help")).toMatchObject({ code: 0, err: "" });
  expect(run("--version").out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  const mistakes = [["nope"], ["--nope"], ["--json"], ["--status", "asleep"], ["ls", "--full"], ["web", "--port", "x"]];
  for (const args of mistakes) {
    expect(run(...args)).toMatchObject({ code: 2, out: "" });
  }
});

test("the web view answers local GET requests only", async () => {
  const feed = { subscribe: (next: Listener) => (next({ sessions: [] }), () => {}) };
  const server = serve(feed, 0);
  const url = `http://127.0.0.1:${server.port}`;
  try {
    const page = await (await fetch(url)).text();
    expect(page).toContain("<title>wtop</title>");
    expect(page).toContain('<html lang="en" data-density="compact" data-wz-density="compact">');
    expect(page).toContain('<link rel="stylesheet" href="/tokens.css" />');
    expect((await fetch(url, { headers: { host: "evil.example" } })).status).toBe(403);
    expect((await fetch(url, { method: "POST" })).status).toBe(405);
    for (const image of ["favicon.svg", "wazoo.svg", "wazoo-light.svg"]) {
      const served = await fetch(`${url}/${image}`);
      expect(served.headers.get("content-type")).toBe("image/svg+xml");
      expect(await served.text()).toContain("<svg");
    }
    const tokens = await fetch(`${url}/tokens.css`);
    expect(tokens.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await tokens.text()).toContain("Wazoo Design Tokens v1.3.0");
    expect((await fetch(`${url}/assets/wazoo.svg`)).status).toBe(404);
    expect((await fetch(`${url}/..%2fserver.ts`)).status).toBe(404);
    const reader = (await fetch(`${url}/api/stream`)).body?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toBe('data: {"sessions":[]}\n\n');
    await reader?.cancel();
  } finally {
    server.stop(true);
  }
});
