// Tailnet access to the web view. Every name here is invented; never use a real tailnet name, address, or login.
import { afterAll, expect, test } from "bun:test";
import { UsageError } from "@/commands/options.ts";
import { tailnetAccess } from "@/commands/tailnet.ts";
import type { Listener } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";

const HOST = "example-pc.example.ts.net";
const ALICE = "alice@example.com";
const feed = { subscribe: (next: Listener) => (next({ sessions: [] }), () => {}) };
const tailnetServer = serve(feed, 0, { host: HOST, logins: new Set([ALICE]) });
const localServer = serve(feed, 0);
const tailnetUrl = `http://127.0.0.1:${tailnetServer.port}`;
const localUrl = `http://127.0.0.1:${localServer.port}`;
afterAll(() => {
  tailnetServer.stop(true);
  localServer.stop(true);
});

// What Tailscale Serve sends on to 127.0.0.1 for a tailnet user: the Host the phone used, plus the headers it adds.
const viaServe = (login: string | undefined, host = HOST): Record<string, string> => ({
  host,
  "x-forwarded-host": host,
  "x-forwarded-proto": "https",
  "x-forwarded-for": "100.64.0.2",
  ...(login === undefined ? {} : { "tailscale-user-login": login, "tailscale-user-name": "Someone" }),
});

const status = async (url: string, headers: Record<string, string> = {}, method = "GET") =>
  (await fetch(url, { method, headers })).status;

function run(...args: string[]) {
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../src/cli.ts`, ...args]);
  return { code: child.exitCode, out: child.stdout.toString(), err: child.stderr.toString() };
}

test("default mode answers this computer only, as before", async () => {
  expect(await status(localUrl)).toBe(200);
  expect(await status(localUrl, { host: `localhost:${localServer.port}` })).toBe(200);
  expect(await status(localUrl, { host: "evil.example" })).toBe(403);
  expect(await status(localUrl, {}, "POST")).toBe(405);
  // Without --tailnet, even a real Serve login is refused.
  expect(await status(localUrl, viaServe(ALICE))).toBe(403);
});

test("default mode refuses anything a proxy forwarded, even with a local Host", async () => {
  const local = `127.0.0.1:${localServer.port}`;
  // Serve passes the Host a client chose, so a tailnet peer could send this one.
  expect(await status(localUrl, viaServe(undefined, local))).toBe(403);
  expect(await status(localUrl, { "tailscale-funnel-request": "?1" })).toBe(403);
  expect(await status(localUrl, { "tailscale-user-login": ALICE })).toBe(403);
  expect(await status(localUrl, { forwarded: "for=100.64.0.2" })).toBe(403);
});

test("tailnet mode answers an allowlisted login, page and stream", async () => {
  const page = await fetch(tailnetUrl, { headers: viaServe(ALICE) });
  expect(page.status).toBe(200);
  expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(await page.text()).toContain("<title>wtop</title>");
  expect(await status(tailnetUrl, viaServe(ALICE, HOST.toUpperCase()))).toBe(200);
  const reader = (await fetch(`${tailnetUrl}/api/stream`, { headers: viaServe(ALICE) })).body?.getReader();
  expect(new TextDecoder().decode((await reader?.read())?.value)).toBe('data: {"sessions":[]}\n\n');
  await reader?.cancel();
});

test("tailnet mode refuses a login that is not on the allowlist", async () => {
  expect(await status(tailnetUrl, viaServe("mallory@example.com"))).toBe(403);
  expect(await status(tailnetUrl, viaServe("ALICE@example.com"))).toBe(403);
  expect(await status(tailnetUrl, viaServe(`${ALICE}, mallory@example.com`))).toBe(403);
  expect(await status(tailnetUrl, viaServe(""))).toBe(403);
});

test("tailnet mode refuses a request with no identity header, such as a tagged device", async () => {
  expect(await status(tailnetUrl, viaServe(undefined))).toBe(403);
  expect(await status(tailnetUrl, { host: HOST })).toBe(403);
});

test("tailnet mode refuses Funnel requests, even with a login", async () => {
  expect(await status(tailnetUrl, { ...viaServe(ALICE), "tailscale-funnel-request": "?1" })).toBe(403);
  expect(await status(tailnetUrl, { ...viaServe(undefined), "tailscale-funnel-request": "?1" })).toBe(403);
});

test("tailnet mode refuses a spoofed Host", async () => {
  expect(await status(tailnetUrl, viaServe(ALICE, "evil.example"))).toBe(403);
  expect(await status(tailnetUrl, viaServe(ALICE, "other-pc.example.ts.net"))).toBe(403);
  expect(await status(tailnetUrl, viaServe(ALICE, `${HOST}.evil.example`))).toBe(403);
  expect(await status(tailnetUrl, { ...viaServe(ALICE), "x-forwarded-host": "evil.example" })).toBe(403);
  // A local Host with Serve's headers falls to the local rule, which refuses forwarded requests.
  expect(await status(tailnetUrl, viaServe(ALICE, `127.0.0.1:${tailnetServer.port}`))).toBe(403);
});

test("tailnet mode still serves only GET, and still answers this computer", async () => {
  expect(await status(tailnetUrl, viaServe(ALICE), "POST")).toBe(405);
  expect(await status(tailnetUrl, viaServe(ALICE), "DELETE")).toBe(405);
  expect(await status(tailnetUrl)).toBe(200);
});

test("tailnet access refuses to start without an allowlist", async () => {
  const detect = async () => HOST;
  await expect(tailnetAccess({ tailnet: true }, detect)).rejects.toThrow(UsageError);
  await expect(tailnetAccess({ tailnet: true, allow: [] }, detect)).rejects.toThrow("at least one --allow");
  await expect(tailnetAccess({ tailnet: true, allow: [" , "] }, detect)).rejects.toThrow(UsageError);
  await expect(tailnetAccess({ tailnet: true, allow: [`${ALICE},`] }, detect)).rejects.toThrow("empty login");
  await expect(tailnetAccess({ allow: [ALICE] }, detect)).rejects.toThrow("only apply with --tailnet");
  expect(run("web", "--tailnet")).toMatchObject({ code: 2, out: "" });
  expect(run("web", "--allow", ALICE)).toMatchObject({ code: 2, out: "" });
});

test("tailnet access takes logins and a *.ts.net host, or finds the host", async () => {
  const access = await tailnetAccess({ tailnet: true, allow: [`${ALICE},bob@example.com`], host: HOST.toUpperCase() });
  expect(access).toEqual({ host: HOST, logins: new Set([ALICE, "bob@example.com"]) });
  expect(await tailnetAccess({ tailnet: true, allow: [ALICE] }, async () => HOST)).toMatchObject({ host: HOST });
  expect(await tailnetAccess({}, async () => HOST)).toBeUndefined();
  const missing = async () => undefined;
  await expect(tailnetAccess({ tailnet: true, allow: [ALICE] }, missing)).rejects.toThrow("pass --host");
  for (const host of ["localhost:4747", "127.0.0.1", "example.com", "evil.ts.net.example.com", "a_b.ts.net"]) {
    await expect(tailnetAccess({ tailnet: true, allow: [ALICE], host }, missing)).rejects.toThrow(
      "not a *.ts.net name",
    );
  }
  expect(await tailnetAccess({ tailnet: true, allow: [ALICE], host: `${HOST}:8443` })).toMatchObject({
    host: `${HOST}:8443`,
  });
});
