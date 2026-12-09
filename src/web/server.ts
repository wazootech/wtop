// The local web view: one page, plus a stream of session updates. It listens on this computer only. It changes nothing
// unless started with `--send`, which passes in `actions`.
import type { Feed } from "@/core/feed.ts";
import { allowed, type Tailnet } from "@/web/access.ts";
import { pageWithToken, refuseAction } from "@/web/guard.ts";

const PING_MS = 5000; // keeps the stream open and notices pages that have gone away
// The only files served besides the page, listed by name so a request can never choose a path. tokens.css is the
// Wazoo design tokens, copied into this repo so the page works offline.
const ASSETS = new Map([
  ["/favicon.svg", "image/svg+xml"],
  ["/wazoo.svg", "image/svg+xml"],
  ["/wazoo-light.svg", "image/svg+xml"],
  ["/tokens.css", "text/css; charset=utf-8"],
]);

const HEADERS = {
  "cache-control": "no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; " +
    "img-src 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
};

/** What `wtop web --send` adds. Without it, the server answers GET requests only. */
export interface WebActions {
  /** The per-process token the page must send back. */
  token: string;
  /** Answers a POST that passed every check in guard.ts. */
  post: (pathname: string, request: Request) => Promise<Response>;
  /** The recent actions, for GET /api/actions. */
  recent: () => Response;
  /** Counts a POST the guard refused, so the page can say how many there were. */
  blocked: () => void;
}

export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { ...HEADERS, "content-type": "application/json" } });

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

/** With `tailnet`, it also answers the people it allows through Tailscale Serve, which forwards to 127.0.0.1 too. */
export function serve(feed: Pick<Feed, "subscribe">, port: number, tailnet?: Tailnet, actions?: WebActions) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request, server) {
      if (!allowed(request, server.port ?? port, tailnet)) return new Response("Forbidden", { status: 403 });
      const { pathname } = new URL(request.url);
      if (actions && request.method === "POST") {
        const refused = refuseAction(request, actions.token, tailnet);
        if (refused) return (actions.blocked(), json({ error: refused }, 403));
        return actions.post(pathname, request);
      }
      if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

      if (pathname === "/") {
        const page = Bun.file(`${import.meta.dir}/index.html`);
        const html = { ...HEADERS, "content-type": "text/html; charset=utf-8" };
        if (!actions) return new Response(page, { headers: html });
        const { body, csp } = pageWithToken(await page.text(), actions.token);
        return new Response(body, { headers: { ...html, "content-security-policy": csp } });
      }
      if (actions && pathname === "/api/actions") return actions.recent();
      const type = ASSETS.get(pathname);
      if (type) {
        const file = Bun.file(`${import.meta.dir}/assets${pathname}`);
        return new Response(file, { headers: { ...HEADERS, "content-type": type } });
      }
      if (pathname === "/api/stream") {
        server.timeout(request, 0); // the stream stays open for as long as the page does
        return new Response(stream(feed), { headers: { ...HEADERS, "content-type": "text/event-stream" } });
      }
      return new Response("Not found", { status: 404 });
    },
  });
}
