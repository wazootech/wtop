// Turns sessions into panels, reading the config again whenever the file changes.
import { stat } from "node:fs/promises";
import { toRecord } from "@/output/json.ts";
import { type Location, parseConfig } from "./config.ts";
import { findJq, matchPanels } from "./jq.ts";
import { customLayout, defaultLayout, type Layout, type PanelSpec } from "./layout.ts";
import { compareSessions, type Session } from "./session.ts";

export type Arrange = (sessions: Session[]) => Promise<Layout>;

const isMissing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

/** Fails when a config exists but cannot be used. Without a config, the default panels apply. */
export function createArranger({ path, explicit }: Location, jq: () => string | null = findJq): Arrange {
  let cache: { stamp: string; specs: PanelSpec[] } | undefined;

  async function load(): Promise<PanelSpec[] | undefined> {
    const info = await stat(path).catch((error: unknown) => {
      if (isMissing(error) && !explicit) return undefined;
      throw new Error(`cannot read the config ${path}: ${error instanceof Error ? error.message : error}`);
    });
    if (!info) return undefined;
    const stamp = `${info.size}:${info.mtimeMs}`;
    if (cache?.stamp === stamp) return cache.specs;
    try {
      cache = { stamp, specs: parseConfig(await Bun.file(path).text()) };
    } catch (error) {
      throw new Error(`invalid config ${path}: ${error instanceof Error ? error.message : error}`);
    }
    return cache.specs;
  }

  return async (sessions) => {
    const specs = await load();
    if (!specs) return defaultLayout(sessions);
    // Queries see records in the usual order, without conversation text.
    const records = [...sessions].sort(compareSessions).map((session) => toRecord(session, false));
    return customLayout(specs, await matchPanels(specs, records, jq()), sessions);
  };
}

/** For the web view: a config that cannot be used shows its error beside the default panels. */
export function orDefault(arrange: Arrange): Arrange {
  return (sessions) =>
    arrange(sessions).catch((error: unknown) => ({
      ...defaultLayout(sessions),
      error: error instanceof Error ? error.message : String(error),
    }));
}
