import { orDefault } from "@/core/arrange.ts";
import { type CollectClosed, withoutText } from "@/core/closed.ts";
import { defaultClaudeDir } from "@/core/collect.ts";
import { createFeed } from "@/core/feed.ts";
import { serve } from "@/web/server.ts";
import { machine } from "./environment.ts";
import { parse, rejectExtra, UsageError } from "./options.ts";
import { TAILNET_OPTIONS, tailnetAccess } from "./tailnet.ts";
import { announce, listen } from "./web-port.ts";

/** web runs `wtop web`: the local web view, on 4747 or the next free port unless --port names one. */
export async function web(args: string[]): Promise<void> {
  const options = {
    port: { type: "string" },
    config: { type: "string" },
    send: { type: "boolean" },
    ...TAILNET_OPTIONS,
  } as const;
  const { values, positionals } = parse(args, options);
  rejectExtra(positionals);
  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535))
    throw new UsageError(`invalid port "${values.port}"`);
  const tailnet = await tailnetAccess(values);
  const claudeDir = defaultClaudeDir();
  const arrange = orDefault(machine.arranger(values.config));
  const collectClosed = machine.closedCollector();
  const closed: CollectClosed = async (owners, since) => (await collectClosed(owners, since)).map(withoutText);
  const feed = createFeed(claudeDir, machine.collector(), arrange, closed);
  // Action code is loaded only with --send (src/cli.ts loads send and open only when they run), so the read-only server
  // never holds it. `lint:imports` and tests/lint-imports.test.ts check both.
  const actions = values.send ? (await import("@/web/send.ts")).createSendActions() : undefined;
  const server = listen((at) => serve(feed, at, tailnet, actions), port);
  for (const line of announce(server.port ?? 0, tailnet, actions !== undefined)) console.error(line);
}
