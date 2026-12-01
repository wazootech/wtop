import { orDefault } from "@/core/arrange.ts";
import { type CollectClosed, withoutText } from "@/core/closed.ts";
import { defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";
import { machine } from "./environment.ts";
import { parse, rejectExtra, UsageError } from "./options.ts";
import { TAILNET_OPTIONS, tailnetAccess } from "./tailnet.ts";

export const DEFAULT_PORT = 4747;

export async function web(args: string[]): Promise<void> {
  const options = {
    port: { type: "string" },
    config: { type: "string" },
    send: { type: "boolean" },
    ...TAILNET_OPTIONS,
  } as const;
  const { values, positionals } = parse(args, options);
  rejectExtra(positionals);
  const port = Number(values.port ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError(`invalid port "${values.port}"`);
  const tailnet = await tailnetAccess(values);
  const claudeDir = defaultClaudeDir();
  const arrange = orDefault(machine.arranger(values.config));
  const collectClosed = machine.closedCollector();
  const closed: CollectClosed = async (owners, since) => (await collectClosed(owners, since)).map(withoutText);
  const feed = createFeed(claudeDir, machine.collector(), arrange, closed);
  // Action code is loaded only with --send (src/cli.ts loads send and open only when they run), so the read-only server
  // never holds it. `lint:imports` and tests/lint-imports.test.ts check both.
  const actions = values.send ? (await import("@/web/send.ts")).createSendActions() : undefined;
  const server = serve(feed, port, tailnet, actions);
  console.error(`wtop web view: http://127.0.0.1:${server.port}`);
  if (actions) console.error("Sending is on: the page can continue a session that is not running, after you confirm.");
  if (tailnet) {
    const people = tailnet.logins.size === 1 ? "1 allowed login" : `${tailnet.logins.size} allowed logins`;
    console.error(`Tailnet access, ${actions ? "with sending" : "read-only"}, for ${people}: https://${tailnet.host}`);
    console.error(`It answers once you run: tailscale serve --bg ${server.port}  (never tailscale funnel)`);
  }
}
