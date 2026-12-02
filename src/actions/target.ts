// Finds the one session `wtop send` or `wtop open` acts on, and whether Claude Code reports it as running.
import { type AgentEntry, listAgents } from "@/claude/agents.ts";
import { BACKGROUND_ID } from "@/claude/ids.ts";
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

/** The entry Claude Code lists as active for the session, or for a session that continues its conversation. */
export async function findRunning(target: Target, sources: Sources): Promise<AgentEntry | undefined> {
  const active = new Map((await sources.listActive()).map((entry) => [entry.sessionId.toLowerCase(), entry]));
  const direct = active.get(target.key.toLowerCase()) ?? active.get(target.id.toLowerCase());
  if (direct) return direct;
  // A background session can continue another session's conversation under its own id.
  const listed = await sources.collect(true);
  const continuing = listed.find((s) => active.has(s.key.toLowerCase()) && (s.transcriptId ?? s.key) === target.id);
  return continuing && active.get(continuing.key.toLowerCase());
}

/** Why wtop will not send to a session Claude Code lists as active. */
export function runningRefusal(target: Target, entry: AgentEntry): string {
  const short = target.key.slice(0, 8);
  if (entry.kind === "background" && entry.state === "done") {
    const id = entry.id && BACKGROUND_ID.test(entry.id) ? entry.id : "<id from claude agents>";
    return (
      `session ${short} finished in the background, but Claude Code still lists it as active, and can for a long ` +
      `time, so a send would start a copy. \`claude stop ${id}\` frees it and keeps its conversation; then send again.`
    );
  }
  return (
    `session ${short} is running, so wtop will not send to it (Claude Code would start a copy). ` +
    "Reply in the session itself, or with Remote Control."
  );
}

/** Throws why wtop will not send, when Claude Code lists the session as active. */
export async function refuseRunning(target: Target, sources: Sources): Promise<void> {
  const entry = await findRunning(target, sources);
  if (entry) throw new Error(runningRefusal(target, entry));
}
