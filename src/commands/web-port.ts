// How `wtop web` picks its port and what it prints once it listens. Without --port it takes 4747 when that is free, or
// the next free port up, so a busy 4747 no longer stops it; a port given with --port is used or refused, never changed.
import type { Tailnet } from "@/web/access.ts";

/** DEFAULT_PORT is the port `wtop web` tries first when it is not given --port. */
export const DEFAULT_PORT = 4747;
/** PORT_TRIES is how many ports, from the first one up, `wtop web` tries before it gives up. */
export const PORT_TRIES = 20;

const inUse = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "EADDRINUSE";

/**
 * listen starts a server with `start` on the `requested` port, or, with none requested, on the first free port from
 * `first` up. Only an address-in-use error moves it to the next port; any other error is thrown as it is.
 */
export function listen<T>(start: (port: number) => T, requested?: number, first = DEFAULT_PORT): T {
  if (requested !== undefined) {
    try {
      return start(requested);
    } catch (error) {
      if (inUse(error)) throw new Error(`port ${requested} is in use; omit --port to pick a free one`);
      throw error;
    }
  }
  const last = first + PORT_TRIES - 1;
  for (let port = first; port <= last; port++) {
    try {
      return start(port);
    } catch (error) {
      if (!inUse(error)) throw error;
    }
  }
  throw new Error(`ports ${first} to ${last} are all in use; pass --port <n> to pick another`);
}

/** announce is the lines `wtop web` prints once it listens on `port`: its address and, with --tailnet, how to reach it. */
export function announce(port: number, tailnet: Tailnet | undefined, sending: boolean): string[] {
  const lines = [`wtop web view: http://127.0.0.1:${port}`];
  if (sending) lines.push("Sending is on: the page can continue a session that is not running, after you confirm.");
  if (!tailnet) return lines;
  const people = tailnet.logins.size === 1 ? "1 allowed login" : `${tailnet.logins.size} allowed logins`;
  lines.push(`Tailnet access, ${sending ? "with sending" : "read-only"}, for ${people}: https://${tailnet.host}`);
  lines.push(`It answers once you run: tailscale serve --bg ${port}  (never tailscale funnel)`);
  if (port !== DEFAULT_PORT) {
    lines.push(
      `This is not port ${DEFAULT_PORT}: a tailscale serve set up earlier for ${DEFAULT_PORT} needs that command to ` +
        `point it at ${port}. Until then it forwards tailnet requests to whatever now holds ${DEFAULT_PORT}.`,
    );
  }
  return lines;
}
