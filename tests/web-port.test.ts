// How `wtop web` picks its port (wazootech/wtop#49). A throwaway Bun.serve holds a port, and the web view's own server
// starts after it. The tailnet name and login are invented.
import { afterEach, expect, test } from "bun:test";
import { announce, DEFAULT_PORT, listen, PORT_TRIES } from "@/commands/web-port.ts";
import type { Listener } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";

const feed = { subscribe: (next: Listener) => (next({ sessions: [] }), () => {}) };
const TAILNET = { host: "example-pc.example.ts.net", logins: new Set(["alice@example.com"]) };
const started: ReturnType<typeof Bun.serve>[] = [];
afterEach(() => {
  for (const server of started.splice(0)) server.stop(true);
});

function hold(port = 0) {
  const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("someone else") });
  started.push(server);
  return server.port ?? 0;
}

const web = (requested: number | undefined, first: number, tailnet?: typeof TAILNET) => {
  const server = listen((at) => serve(feed, at, tailnet), requested, first);
  started.push(server);
  return server.port ?? 0;
};

/** freePair finds two free neighbouring ports, so the test can hold the first and expect the second. */
function freePair(): number {
  for (let tries = 0; tries < 50; tries++) {
    const port = hold();
    try {
      hold(port + 1);
    } catch {
      continue;
    }
    for (const server of started.splice(0)) server.stop(true);
    return port;
  }
  throw new Error("no two free neighbouring ports");
}

test("without --port it takes the first port when it is free", () => {
  const first = freePair();
  expect(web(undefined, first)).toBe(first);
});

test("without --port it takes the next port when the first is in use", async () => {
  const first = freePair();
  hold(first);
  const port = web(undefined, first);
  expect(port).toBe(first + 1);
  expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
});

test("with --tailnet it follows the chosen port, and the Host check accepts it", async () => {
  const first = freePair();
  hold(first);
  const port = web(undefined, first, TAILNET);
  expect(port).toBe(first + 1);
  expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
  const lines = announce(port, TAILNET, false);
  expect(lines).toContain(`It answers once you run: tailscale serve --bg ${port}  (never tailscale funnel)`);
  expect(lines.at(-1)).toContain(`a tailscale serve set up earlier for ${DEFAULT_PORT} needs that command`);
});

test("an explicit --port that is in use fails with wtop's own message", () => {
  const port = hold();
  expect(() => web(port, DEFAULT_PORT)).toThrow(`port ${port} is in use; omit --port to pick a free one`);
});

test("it gives up after PORT_TRIES ports, and rethrows other errors as they are", () => {
  const busy = Object.assign(new Error("busy"), { code: "EADDRINUSE" });
  const tried: number[] = [];
  const start = (port: number) => {
    tried.push(port);
    throw busy;
  };
  expect(() => listen(start, undefined, 5000)).toThrow(`ports 5000 to ${5000 + PORT_TRIES - 1} are all in use`);
  expect(tried).toHaveLength(PORT_TRIES);
  const other = new Error("permission denied");
  const fail = () => {
    throw other;
  };
  expect(() => listen(fail, undefined, 5000)).toThrow(other);
  expect(() => listen(fail, 5000)).toThrow(other);
});

test("on 4747 it prints no warning about an earlier tailscale serve", () => {
  const lines = announce(DEFAULT_PORT, TAILNET, true);
  expect(lines[0]).toBe(`wtop web view: http://127.0.0.1:${DEFAULT_PORT}`);
  expect(lines.join("\n")).not.toContain("set up earlier");
  expect(announce(DEFAULT_PORT + 1, undefined, false)).toEqual([`wtop web view: http://127.0.0.1:${DEFAULT_PORT + 1}`]);
});
