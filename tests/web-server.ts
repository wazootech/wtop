// A web view with sending on, against a stand-in `claude`, for the web send tests. Every id, folder, and login here is
// invented; never copy real session data into this repository.
import { rm } from "node:fs/promises";
import type { Sources } from "@/actions/target.ts";
import type { AgentEntry } from "@/claude/agents.ts";
import type { ClosedSession } from "@/core/closed.ts";
import type { Listener } from "@/core/feed.ts";
import { createLedger } from "@/actions/ledger.ts";
import type { Tailnet } from "@/web/access.ts";
import { createSendActions, type Options } from "@/web/send.ts";
import { serve } from "@/web/server.ts";
import type { Fake } from "./fake-claude.ts";

export const ID = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`;
export const HOST = "example-pc.example.ts.net";
export const ALICE = "alice@example.com";

const feed = { subscribe: (next: Listener) => (next({ sessions: [] }), () => {}) };

/** What the stand-in sources report: closed sessions in the fake's work folder, and which ids are running. */
export interface World {
  closed: string[];
  active: string[];
}

export const executable = (fake: Fake) => `${fake.dir}/bin/claude${process.platform === "win32" ? ".exe" : ""}`;

export function sources(fake: Fake, world: World): Sources {
  const closed = (key: string): ClosedSession => ({ key, folder: "work", cwd: fake.work, resume: "", prs: [] });
  const entry = (sessionId: string): AgentEntry => ({ sessionId, cwd: fake.work, kind: "interactive", startedAt: 1 });
  return {
    collect: async () => [],
    collectClosed: async () => world.closed.map(closed),
    listActive: async () => world.active.map(entry),
  };
}

/** Starts a server on a free port. `url` is what a browser on this computer would have opened. */
export function start(fake: Fake, world: World, options: Options & { tailnet?: Tailnet } = {}) {
  const ledger = createLedger(`${fake.dir}/state/sent`);
  const actions = createSendActions({
    sources: sources(fake, world),
    ledger,
    executable: executable(fake),
    limit: () => true,
    ...options,
  });
  const server = serve(feed, 0, options.tailnet, actions);
  const url = `http://127.0.0.1:${server.port}`;
  return { server, url, stop: () => server.stop(true) };
}

export const reset = (fake: Fake) =>
  Promise.all([
    rm(`${fake.dir}/state`, { recursive: true, force: true }),
    rm(`${fake.dir}/calls.jsonl`, { force: true }),
  ]);

/** The token, read the way the page reads it: from the page's own GET response. */
export async function tokenOf(url: string, headers: Record<string, string> = {}): Promise<string> {
  const html = await (await fetch(url, { headers })).text();
  return /<meta name="wtop-send" content="([^"]+)"/.exec(html)?.[1] ?? "";
}

/** A POST the page itself would send. `over` replaces headers; `undefined` leaves one out. */
export function post(url: string, token: string, body: object, over: Record<string, string | undefined> = {}) {
  const headers: Record<string, string | undefined> = {
    "content-type": "application/json",
    origin: url,
    "sec-fetch-site": "same-origin",
    "x-wtop-token": token,
    ...over,
  };
  const kept = Object.entries(headers).filter((pair): pair is [string, string] => pair[1] !== undefined);
  return fetch(`${url}/api/send`, { method: "POST", headers: kept, body: JSON.stringify(body) });
}

/** A response's JSON, as an object. */
export const body = async (response: Response) => (await response.json()) as Record<string, unknown>;
