// The local web view: one page, plus a stream of session updates. It listens on this computer only and changes nothing.
import type { Feed } from "@/core/feed.ts";

const PING_MS = 5000; // keeps the stream open and notices pages that have gone away
// The only files served besides the page, listed by name so a request can never choose a path.
const IMAGES = new Set(["/favicon.svg", "/wazoo.svg", "/wazoo-light.svg"]);

const HEADERS = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; " +
    "frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};

function stream(feed: Pick<Feed, "subscribe">): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let stop = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const unsubscribe = feed.subscribe((update) => send(`data: ${JSON.stringify(update)}\n\n`));
      const timer = setInterval(() => send(": ping\n\n"), PING_MS);
      stop = () => {
        clearInterval(timer);
        unsubscribe();
      };
    },
    cancel() {
      stop();
    },
  });
}

export function serve(feed: Pick<Feed, "subscribe">, port: number) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch(request, server) {
      // Rejecting other Host values stops a web page from reading this data through DNS rebinding.
      const host = request.headers.get("host");
      const allowed = [`127.0.0.1:${server.port}`, `localhost:${server.port}`];
      if (!host || !allowed.includes(host)) return new Response("Forbidden", { status: 403 });
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

      const { pathname } = new URL(request.url);
      if (pathname === "/") {
        const page = Bun.file(`${import.meta.dir}/index.html`);
        return new Response(page, { headers: { ...HEADERS, "content-type": "text/html; charset=utf-8" } });
      }
      if (IMAGES.has(pathname)) {
        const image = Bun.file(`${import.meta.dir}/assets${pathname}`);
        return new Response(image, { headers: { ...HEADERS, "content-type": "image/svg+xml" } });
      }
      if (pathname === "/api/stream") {
        server.timeout(request, 0); // the stream stays open for as long as the page does
        return new Response(stream(feed), { headers: { ...HEADERS, "content-type": "text/event-stream" } });
      }
      return new Response("Not found", { status: 404 });
    },
  });
}
