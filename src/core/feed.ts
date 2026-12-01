// Pushes fresh session records to subscribers as files change. Used by `wtop watch` and the web view.
import { type FSWatcher, watch } from "node:fs";
import { changeKind, WATCHED_FOLDERS } from "@/claude/changes.ts";
import type { Arrange } from "./arrange.ts";
import { type ClosedSession, type CollectClosed, DEFAULT_SINCE_MS } from "./closed.ts";
import type { Collect } from "./collect.ts";
import { report } from "./diagnostics.ts";
import type { Layout } from "./layout.ts";
import type { Session } from "./session.ts";

const GATHER_MS = 150; // lets a burst of file writes settle into one update
const FALLBACK_MS = 5000; // catches anything the file watcher misses, such as a process that was killed

export type Update = { sessions: Session[]; layout?: Layout; closed?: ClosedSession[] } | { error: string };
export type Listener = (update: Update) => void;
type Kind = "list" | "detail";

function watchFolders(claudeDir: string, onChange: (kind: Kind) => void): FSWatcher[] {
  return WATCHED_FOLDERS.flatMap((folder) => {
    const failed = (error: unknown) => report(`wtop: not watching ${folder}, polling instead: ${error}`);
    try {
      const watcher = watch(`${claudeDir}/${folder}`, { recursive: true }, (_event, file) => {
        const kind = file ? changeKind(`${folder}/${file}`) : undefined;
        if (kind) onChange(kind);
      });
      return [watcher.on("error", failed)];
    } catch (error) {
      failed(error);
      return [];
    }
  });
}

/** Watches only while someone is subscribed, so a finished command can exit. `closed` adds recently closed sessions. */
export function createFeed(claudeDir: string, collect: Collect, arrange?: Arrange, closed?: CollectClosed) {
  const listeners = new Set<Listener>();
  let latest: { text: string; update: Update } | undefined;
  let pending: Kind | undefined;
  let updating = false;
  let stop = () => {};

  async function request(kind: Kind) {
    if (kind === "list" || !pending) pending = kind;
    if (updating) return;
    updating = true;
    while (pending && listeners.size) {
      await Bun.sleep(GATHER_MS);
      const refreshList = pending === "list";
      pending = undefined;
      const update: Update = await collect(refreshList)
        .then(async (sessions) => ({
          sessions,
          layout: await arrange?.(sessions),
          closed: await closed?.(sessions, DEFAULT_SINCE_MS),
        }))
        .catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
      const text = JSON.stringify(update);
      if (text === latest?.text) continue;
      latest = { text, update };
      for (const listener of listeners) listener(update);
    }
    updating = false;
  }

  function start() {
    const watchers = watchFolders(claudeDir, request);
    const timer = setInterval(() => request("list"), FALLBACK_MS);
    stop = () => {
      clearInterval(timer);
      for (const watcher of watchers) watcher.close();
    };
  }

  return {
    /** Looks again now. Subscribers hear of it only if something changed. */
    refresh: () => void request("list"),
    /** The saved update may be old if nobody was subscribed, so a fresh one follows it. */
    subscribe(listener: Listener): () => void {
      if (!listeners.size) start();
      listeners.add(listener);
      if (latest) listener(latest.update);
      request("list");
      return () => {
        if (listeners.delete(listener) && !listeners.size) stop();
      };
    },
  };
}

export type Feed = ReturnType<typeof createFeed>;
