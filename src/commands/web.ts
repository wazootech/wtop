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
  const options = { port: { type: "string" }, config: { type: "string" }, ...TAILNET_OPTIONS } as const;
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
  const server = serve(feed, port, tailnet);
  console.error(`wtop web view: http://127.0.0.1:${server.port}`);
  if (tailnet) {
    const people = tailnet.logins.size === 1 ? "1 allowed login" : `${tailnet.logins.size} allowed logins`;
    console.error(`Tailnet access, read-only, for ${people}: https://${tailnet.host}`);
    console.error(`It answers once you run: tailscale serve --bg ${server.port}  (never tailscale funnel)`);
  }
}
