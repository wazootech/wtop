// Sending from the web view: what `wtop web --send` allows, and the attacks it refuses. Every id, folder, and login
// here is invented; never copy real session data into this repository.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import type { Listener } from "@/core/feed.ts";
import { createLimiter } from "@/web/limits.ts";
import { serve } from "@/web/server.ts";
import { calls, CLI, createFake, type Fake, fakeEnv, writeClosed } from "./fake-claude.ts";
import { ALICE, body, HOST, ID, post, reset, start, tokenOf, type World } from "./web-server.ts";

// Everything a shell would read: quotes, substitution, backticks, a variable, line breaks, and command separators.
const TRICKY = `it's "quoted" $(touch pwned) \`touch pwned\` $HOME %PATH% & echo hi; | > out\nsecond line`;
const world: World = { closed: [], active: [] };
let fake: Fake;
let local: ReturnType<typeof start>;
let token = "";

beforeAll(async () => {
  fake = await createFake();
  local = start(fake, world);
  token = await tokenOf(local.url);
}, 60_000);
afterAll(async () => {
  local.stop();
  await fake.cleanup();
});
beforeEach(async () => {
  Object.assign(world, { closed: [ID(1), ID(2)], active: [] });
  await reset(fake);
});

const send = (message: string, session = ID(1)) => ({ session, message, confirm: true });

test("without --send the server stays GET-only, and the page has no token", async () => {
  const feed = { subscribe: (next: Listener) => (next({ sessions: [] }), () => {}) };
  const plain = serve(feed, 0);
  const url = `http://127.0.0.1:${plain.port}`;
  try {
    expect((await post(url, token, send("hi"))).status).toBe(405);
    expect((await fetch(`${url}/api/actions`)).status).toBe(404);
    const page = await fetch(url);
    expect(page.headers.get("content-security-policy")).toContain("script-src 'unsafe-inline'");
    expect(await page.text()).not.toContain(`<meta name="wtop-send"`);
    expect(await calls(fake)).toEqual([]);
  } finally {
    plain.stop(true);
  }
});

test("hands the page a token, and allows only its own nonce-marked script", async () => {
  expect(token).toMatch(/^[\w-]{43}$/);
  const page = await fetch(local.url);
  const csp = page.headers.get("content-security-policy") ?? "";
  const nonce = /script-src 'nonce-([\w-]+)'/.exec(csp)?.[1];
  expect(nonce).toBeDefined();
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("form-action 'none'");
  expect(await page.text()).toContain(`<script nonce="${nonce}">`);
});

test("previews the command without the message, then runs it with the message intact", async () => {
  const preview = await post(local.url, token, { session: ID(1), message: TRICKY });
  expect(preview.status).toBe(200);
  const plan = await body(preview);
  expect(plan.argv).toEqual(["claude", "--resume", ID(1), "--bg", "--"]);
  expect(JSON.stringify(plan)).not.toContain("quoted");
  expect(await calls(fake)).toEqual([]);

  const sent = await post(local.url, token, send(TRICKY));
  expect(await body(sent)).toMatchObject({ outcome: "sent", exitCode: 0 });
  const [call, extra] = await calls(fake);
  expect(call?.args).toEqual(["--resume", ID(1), "--bg", "--", TRICKY]);
  expect(realpathSync(call?.cwd ?? "")).toBe(realpathSync(fake.work));
  expect(extra).toBeUndefined();
});

test("lists recent actions without their text, and counts refused requests", async () => {
  const fresh = start(fake, world);
  try {
    const own = await tokenOf(fresh.url);
    await post(fresh.url, own, send("secret words"));
    await post(fresh.url, "x".repeat(43), send("other words"));
    const text = await (await fetch(`${fresh.url}/api/actions`)).text();
    const log = JSON.parse(text);
    expect(log.blocked).toBe(1);
    expect(log.entries).toEqual([{ time: expect.any(Number), session: ID(1), outcome: "sent" }]);
    expect(text).not.toContain("words");
  } finally {
    fresh.stop();
  }
});

test("refuses a missing or wrong token", async () => {
  const wrong = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
  for (const value of [undefined, "", wrong, token.slice(1), `${token}x`]) {
    const response = await post(local.url, token, send("hi"), { "x-wtop-token": value });
    expect(response.status).toBe(403);
  }
  expect(await calls(fake)).toEqual([]);
});

test("refuses a missing, mismatched, or null Origin", async () => {
  const port = new URL(local.url).port;
  for (const origin of [
    undefined,
    "null",
    "http://evil.example",
    `http://localhost:${port}`,
    `https://127.0.0.1:${port}`,
  ]) {
    expect((await post(local.url, token, send("hi"), { origin })).status).toBe(403);
  }
  // The same page opened as localhost has that origin, and works.
  const host = `localhost:${port}`;
  const ok = await post(local.url, token, send("hi"), { host, origin: `http://${host}` });
  expect(ok.status).toBe(200);
  expect((await calls(fake)).length).toBe(1);
});

test("refuses a request a browser marks as cross-site or same-site", async () => {
  for (const site of ["cross-site", "same-site", "none"]) {
    expect((await post(local.url, token, send("hi"), { "sec-fetch-site": site })).status).toBe(403);
  }
  expect(await calls(fake)).toEqual([]);
});

test("refuses bodies a form or a simple cross-site request can send", async () => {
  const types = ["application/x-www-form-urlencoded", "text/plain", "multipart/form-data; boundary=x", undefined];
  for (const type of types) {
    expect((await post(local.url, token, send("hi"), { "content-type": type })).status).toBe(403);
  }
  expect((await post(local.url, token, send("hi"), { "content-type": "application/json; charset=utf-8" })).status).toBe(
    200,
  );
});

test("refuses a foreign Host, as DNS rebinding would send", async () => {
  const response = await post(local.url, token, send("hi"), { host: "evil.example", origin: "http://evil.example" });
  expect(response.status).toBe(403);
  expect(await calls(fake)).toEqual([]);
});

test("in tailnet mode, needs an allowlisted login from Serve, and the HTTPS origin", async () => {
  const tailnet = start(fake, world, { tailnet: { host: HOST, logins: new Set([ALICE]) } });
  const viaServe = (login?: string) => ({
    host: HOST,
    "x-forwarded-host": HOST,
    ...(login === undefined ? {} : { "tailscale-user-login": login }),
  });
  try {
    const own = await tokenOf(tailnet.url, viaServe(ALICE));
    expect(own).not.toBe("");
    expect(await tokenOf(tailnet.url, viaServe("bob@example.com"))).toBe("");
    const as = (login: string | undefined, origin = `https://${HOST}`) =>
      post(tailnet.url, own, send("hi"), { ...viaServe(login), origin });
    expect((await as("bob@example.com")).status).toBe(403);
    expect((await as(undefined)).status).toBe(403);
    expect((await as(ALICE, `http://${HOST}`)).status).toBe(403);
    expect((await as(ALICE)).status).toBe(200);
    expect((await calls(fake)).length).toBe(1);
  } finally {
    tailnet.stop();
  }
});

test("refuses a running session, an unknown one, and a message it cannot show", async () => {
  world.active = [ID(1)];
  const running = await post(local.url, token, send("hi"));
  expect(running.status).toBe(409);
  expect((await body(running)).error).toContain("is running");
  expect((await body(await post(local.url, token, send("hi", "ffff")))).error).toContain("no session matches");
  expect((await post(local.url, token, send("a\u001b[2Jb", ID(2)))).status).toBe(409);
  expect(await calls(fake)).toEqual([]);
});

test("refuses a second send to a session within the cooldown, even two at once", async () => {
  const [first, second] = await Promise.all([post(local.url, token, send("one")), post(local.url, token, send("two"))]);
  expect([first.status, second.status].sort()).toEqual([200, 409]);
  const again = await post(local.url, token, send("three"));
  expect((await body(again)).error).toContain("moments ago");
  expect((await calls(fake)).length).toBe(1);
  // Another session is not held up.
  expect((await post(local.url, token, send("hi", ID(2)))).status).toBe(200);
});

test("limits how many requests it answers across sessions", async () => {
  const limited = start(fake, world, { limit: createLimiter(2, 60_000) });
  try {
    const own = await tokenOf(limited.url);
    const preview = { session: ID(1), message: "hi" };
    expect((await post(limited.url, own, preview)).status).toBe(200);
    expect((await post(limited.url, own, preview)).status).toBe(200);
    expect((await post(limited.url, own, send("hi", ID(2)))).status).toBe(429);
    expect(await calls(fake)).toEqual([]);
  } finally {
    limited.stop();
  }
});

test("wtop web --send turns sending on, and plain wtop web leaves it off", async () => {
  await writeClosed(fake, ID(1), fake.work);
  for (const [flags, on] of [
    [["--send"], true],
    [[], false],
  ] as const) {
    const child = Bun.spawn([process.execPath, CLI, "web", "--port", "0", ...flags], {
      env: fakeEnv(fake),
      stderr: "pipe",
    });
    try {
      const reader = child.stderr.getReader();
      let printed = "";
      while (!printed.includes("\n")) printed += new TextDecoder().decode((await reader.read()).value);
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec(printed)?.[0] ?? "";
      expect((await tokenOf(url)) !== "").toBe(on);
    } finally {
      child.kill();
    }
  }
}, 30_000);
