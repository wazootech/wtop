// Local, read-only dashboard for Claude Code sessions. Listens on this computer only.
// Changes under ~/.claude are pushed to open pages as server-sent events.
import { changeKind, createCollector } from "./collect.ts";

const PORT = 4747;
const GATHER_MS = 150; // lets a burst of file writes settle into one update
const FALLBACK_MS = 5000; // catches anything the file watcher misses, such as a process that was killed

const home = Deno.env.get("USERPROFILE") ?? Deno.env.get("HOME");
if (!home) throw new Error("Cannot find the home directory");
const claudeDir = `${home}/.claude`;
const collect = createCollector(claudeDir);

type Client = ReadableStreamDefaultController<Uint8Array>;
const clients = new Set<Client>();
const encoder = new TextEncoder();
let latest: string | undefined;
let pending: "list" | "detail" | undefined;
let updating = false;

function send(client: Client, text: string) {
  try {
    client.enqueue(encoder.encode(text));
  } catch {
    clients.delete(client);
  }
}

async function update(kind: "list" | "detail") {
  if (kind === "list" || !pending) pending = kind;
  if (updating) return;
  updating = true;
  while (pending && clients.size) {
    await new Promise((resolve) => setTimeout(resolve, GATHER_MS));
    const refreshList = pending === "list";
    pending = undefined;
    let message: string;
    try {
      message = JSON.stringify({ sessions: await collect(refreshList) });
    } catch (error) {
      console.error(error);
      message = JSON.stringify({ error: String(error) });
    }
    if (message !== latest) {
      latest = message;
      for (const client of clients) send(client, `data: ${message}\n\n`);
    }
  }
  updating = false;
}

async function watch() {
  const folders = ["sessions", "jobs", "projects"].map((name) => `${claudeDir}/${name}`);
  for await (const event of Deno.watchFs(folders)) {
    if (event.kind === "access") continue;
    for (const path of event.paths) {
      const kind = changeKind(path.slice(claudeDir.length));
      if (kind) update(kind);
    }
  }
}

setInterval(() => {
  for (const client of clients) send(client, ": ping\n\n");
  if (clients.size) update("list");
}, FALLBACK_MS);

watch().catch((error) => console.error(`File watching stopped, updating every ${FALLBACK_MS}ms instead: ${error}`));

const headers = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};

Deno.serve({ hostname: "127.0.0.1", port: PORT }, async (request) => {
  // Rejecting other Host values stops a web page from reading this data through DNS rebinding.
  const host = request.headers.get("host");
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return new Response("Forbidden", { status: 403 });
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

  const { pathname } = new URL(request.url);
  if (pathname === "/") {
    const page = await Deno.readTextFile(new URL("./index.html", import.meta.url));
    return new Response(page, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  }
  if (pathname === "/api/stream") {
    let client: Client;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        client = controller;
        clients.add(client);
        // The saved copy may be old if no page was open, so a fresh update follows it.
        if (latest) send(client, `data: ${latest}\n\n`);
        update("list");
      },
      cancel() {
        clients.delete(client);
      },
    });
    return new Response(body, { headers: { ...headers, "content-type": "text/event-stream" } });
  }
  return new Response("Not found", { status: 404 });
});
