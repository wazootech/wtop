// Finds the one session `wtop send` acts on, and whether Claude Code reports it as running.
import type { AgentEntry } from "@/claude/agents.ts";
import { findSession } from "@/commands/show.ts";
import type { CollectClosed } from "@/core/closed.ts";
import { DEFAULT_SINCE_MS } from "@/core/closed.ts";
import type { Collect } from "@/core/collect.ts";

export interface Target {
  /** The id wtop matched, as `wtop ls` shows it. */
  key: string;
  name?: string;
  /** The conversation to continue: the id given to `claude --resume`. */
  id: string;
  /** Untrusted: it comes from Claude Code's list or a transcript. */
  cwd: string;
}

export interface Sources {
  collect: Collect;
  collectClosed: CollectClosed;
  /** Sessions Claude Code reports as active, interactive or background. */
  listActive: () => Promise<AgentEntry[]>;
}

/** Listed sessions (running, or finished in the background) and recently closed ones. */
export async function findTarget(query: string, sources: Sources): Promise<Target> {
  const listed = await sources.collect(true);
  const closed = await sources.collectClosed(listed, DEFAULT_SINCE_MS);
  const candidates: Target[] = [
    ...listed.map((s) => ({ key: s.key, name: s.name, id: s.transcriptId ?? s.key, cwd: s.cwd })),
    ...closed.map((s) => ({ key: s.key, id: s.key, cwd: s.cwd })),
  ];
  return findSession(candidates, query);
}

/** Whether Claude Code lists the session, or a session that continues its conversation, as active right now. */
export async function isRunning(target: Target, sources: Sources): Promise<boolean> {
  const active = new Set((await sources.listActive()).map((entry) => entry.sessionId.toLowerCase()));
  if (active.has(target.key.toLowerCase()) || active.has(target.id.toLowerCase())) return true;
  // A background session can continue another session's conversation under its own id.
  const listed = await sources.collect(true);
  return listed.some((s) => active.has(s.key.toLowerCase()) && (s.transcriptId ?? s.key) === target.id);
}
