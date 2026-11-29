// Local, read-only dashboard for Claude Code sessions. Listens on this computer only.
// Changes under ~/.claude are pushed to open pages as server-sent events.
import { watch } from "node:fs";
import { homedir } from "node:os";
import { changeKind, createCollector } from "./collect.ts";

const PORT = 4747;
const GATHER_MS = 150; // lets a burst of file writes settle into one update
const FALLBACK_MS = 5000; // catches anything the file watcher misses, such as a process that was killed

const claudeDir = `${homedir()}/.claude`;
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
    await Bun.sleep(GATHER_MS);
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

for (const folder of ["sessions", "jobs", "projects"]) {
  const failed = (error: unknown) =>
    console.error(`Not watching ${folder}, updating every ${FALLBACK_MS}ms instead: ${error}`);
  try {
    watch(`${claudeDir}/${folder}`, { recursive: true }, (_event, file) => {
      const kind = file ? changeKind(`${folder}/${file}`) : undefined;
      if (kind) update(kind);
    }).on("error", failed);
  } catch (error) {
    failed(error);
  }
}

setInterval(() => {
  for (const client of clients) send(client, ": ping\n\n");
  if (clients.size) update("list");
}, FALLBACK_MS);

const headers = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: PORT,
  async fetch(request, server) {
    // Rejecting other Host values stops a web page from reading this data through DNS rebinding.
    const host = request.headers.get("host");
    if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return new Response("Forbidden", { status: 403 });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

    const { pathname } = new URL(request.url);
    if (pathname === "/") {
      const page = Bun.file(`${import.meta.dir}/index.html`);
      return new Response(page, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
    }
    if (pathname === "/api/stream") {
      server.timeout(request, 0); // the stream stays open for as long as the page does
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
  },
});

console.log(`Claude sessions dashboard: http://${server.hostname}:${server.port}`);
