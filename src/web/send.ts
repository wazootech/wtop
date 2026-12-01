// The web view's one action, on only with `wtop web --send`: continue one session that is not running, as `wtop send`
// does. server.ts has already checked Host, login, token, and Origin. This module makes every check `wtop send` makes,
// again on the confirming request, and is the only web module that may import src/actions/ (`lint:imports`).
import { planSend, withoutMessage } from "@/actions/command.ts";
import { createLedger, type Ledger, recentlySent } from "@/actions/ledger.ts";
import { checkFolder, run } from "@/actions/run.ts";
import { findTarget, isRunning, type Sources, type Target } from "@/actions/target.ts";
import { listAgents } from "@/claude/agents.ts";
import { createClosedCollector } from "@/core/closed.ts";
import { createCollector, defaultClaudeDir } from "@/core/collect.ts";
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

const defaultSources = (): Sources => ({
  collect: createCollector(defaultClaudeDir()),
  collectClosed: createClosedCollector(defaultClaudeDir()),
  listActive: () => listAgents(false),
});

async function refuseBusy(target: Target, id: string, sources: Sources, ledger: Ledger): Promise<void> {
  const left = await ledger.wait(id);
  if (left > 0) throw recentlySent(id, left);
  if (await isRunning(target, sources)) {
    throw new Error(
      `session ${target.key.slice(0, 8)} is running, so wtop will not send to it (Claude Code would start a copy). ` +
        "Reply in the session itself, or with Remote Control.",
    );
  }
}

export function createSendActions(options: Options = {}): WebActions {
  const { sources = defaultSources(), ledger = createLedger(), executable } = options;
  const limit = options.limit ?? createLimiter(RATE.max, RATE.windowMs);
  const log = createLog();
  const token = createToken();

  async function send(body: Body, record: (session: string, outcome: Entry["outcome"]) => void) {
    const target = await findTarget(body.session, sources);
    try {
      const plan = planSend(target, body.message);
      await refuseBusy(target, plan.id, sources, ledger);
      await checkFolder(plan.cwd);
      if (!body.confirm) return json({ argv: withoutMessage(plan), cwd: plan.cwd });
      await ledger.claim(plan.id); // before running, so a second request for this session fails here
      const result = await run(plan, executable);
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
