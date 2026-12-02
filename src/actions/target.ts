// Finds the one session `wtop send` or `wtop open` acts on, and whether Claude Code reports it as running.
import { type AgentEntry, listAgents } from "@/claude/agents.ts";
import { findSession } from "@/commands/show.ts";
import { type CollectClosed, createClosedCollector, DEFAULT_SINCE_MS } from "@/core/closed.ts";
import { type Collect, createCollector, defaultClaudeDir } from "@/core/collect.ts";

export interface Target {
  /** The id wtop matched, as `wtop ls` shows it. */
  key: string;
  name?: string;
  /** The conversation to continue: the id given to `claude --resume`. */
  id: string;
  /** Untrusted: it comes from Claude Code's list or a transcript. */
  cwd: string;
  /** What Claude Code lists it as, such as `background` or `interactive`, or `closed` for a closed session. */
  kind?: string;
  /** For a background session, the short id `claude attach` takes. Untrusted, like `cwd`. */
  job?: string;
}

export interface Sources {
  collect: Collect;
  collectClosed: CollectClosed;
  /** Sessions Claude Code reports as active, interactive or background. */
  listActive: () => Promise<AgentEntry[]>;
}

export const machineSources = (): Sources => ({
  collect: createCollector(defaultClaudeDir()),
  collectClosed: createClosedCollector(defaultClaudeDir()),
  listActive: () => listAgents(false),
});

/** The id in the `claude attach <id>` command the session record carries. */
const jobOf = (attach?: string) => /^claude attach (\S+)$/.exec(attach ?? "")?.[1];

/** Listed sessions (running, or finished in the background) and recently closed ones. */
export async function findTarget(query: string, sources: Sources): Promise<Target> {
  const listed = await sources.collect(true);
  const closed = await sources.collectClosed(listed, DEFAULT_SINCE_MS);
  const candidates: Target[] = [
    ...listed.map((s) => {
      const id = s.transcriptId ?? s.key;
      return { key: s.key, name: s.name, id, cwd: s.cwd, kind: s.kind, job: jobOf(s.attach) };
    }),
    ...closed.map((s) => ({ key: s.key, id: s.key, cwd: s.cwd, kind: "closed" })),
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
