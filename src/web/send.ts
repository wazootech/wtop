// The web view's one action, on only with `wtop web --send`: continue one session that is not running, as `wtop send`
// does. server.ts has already checked Host, login, token, and Origin. This module makes every check `wtop send` makes,
// again on the confirming request, and is the only web module that may import src/actions/ (`lint:imports`).
import { createLedger, type Ledger } from "@/actions/ledger.ts";
import { prepareSend } from "@/actions/prepare.ts";
import { findTarget, machineSources, type Sources } from "@/actions/target.ts";
import { createToken } from "@/web/guard.ts";
import { createLimiter, createLog, type Entry } from "@/web/limits.ts";
import { json, type WebActions } from "@/web/server.ts";

const MAX_BODY = 16 * 1024;
/** Previews and sends together, across all sessions. A preview and its confirm count as two. */
export const RATE = { max: 6, windowMs: 60_000 };

export interface Options {
  sources?: Sources;
  ledger?: Ledger;
  /** The `claude` to run; by default, the one on PATH. Tests pass a stand-in. */
  executable?: string;
  limit?: () => boolean;
}

interface Body {
  session: string;
  message: string;
  /** Without it, the request only previews the command. With it, the command runs. */
  confirm: boolean;
}

class Refused extends Error {}

async function readBody(request: Request): Promise<Body> {
  const length = Number(request.headers.get("content-length"));
  if (!length || length > MAX_BODY) throw new Refused("the request body is missing or too large");
  let value: unknown;
  try {
    value = JSON.parse(await request.text());
  } catch {
    throw new Refused("the request body is not JSON");
  }
  const { session, message, confirm } = (typeof value === "object" && value !== null ? value : {}) as Partial<Body>;
  if (typeof session !== "string" || !session || session.length > 100) throw new Refused("no session was named");
  if (typeof message !== "string") throw new Refused("no message was given");
  return { session, message, confirm: confirm === true };
}

export function createSendActions(options: Options = {}): WebActions {
  const { sources = machineSources(), ledger = createLedger(), executable } = options;
  const limit = options.limit ?? createLimiter(RATE.max, RATE.windowMs);
  const log = createLog();
  const token = createToken();

  async function send(body: Body, record: (session: string, outcome: Entry["outcome"]) => void) {
    const target = await findTarget(body.session, sources);
    try {
      const prepared = await prepareSend(target, body.message, { sources, ledger, executable });
      if (!body.confirm) return json({ argv: prepared.argv, cwd: prepared.plan.cwd });
      const result = await prepared.run();
      record(target.key, result.outcome);
      return json({ outcome: result.outcome, exitCode: result.exitCode, note: result.note });
    } catch (error) {
      if (body.confirm) record(target.key, "refused");
      throw error;
    }
  }

  return {
    token,
    blocked: log.block,
    recent: () => json(log.list()),
    async post(pathname, request) {
      if (pathname !== "/api/send") return json({ error: "not found" }, 404);
      if (!limit()) return json({ error: "too many requests. Wait a minute and try again" }, 429);
      try {
        const body = await readBody(request);
        return await send(body, (session, outcome) => log.add({ time: Date.now(), session, outcome }));
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return json({ error: message }, error instanceof Refused ? 400 : 409);
      }
    },
  };
}
