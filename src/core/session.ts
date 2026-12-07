// The session record shared by the CLI and the web view, and the rules for grouping and ordering it.

export const STATUSES = ["needs", "working", "recent", "parked", "done"] as const;
export type Status = (typeof STATUSES)[number];

export const PARKED_AFTER_MS = 24 * 60 * 60 * 1000;

export interface PullRequest {
  url: string;
  label: string;
}

/** Why the last turn did not finish normally. */
export interface Problem {
  kind: "interrupted" | "error";
  text?: string;
}

/** What a session's history says about it. */
export interface Details {
  title?: string;
  lastPrompt?: string;
  lastReply?: string;
  recap?: string;
  nextStep?: string;
  currentStep?: string;
  lastActivity?: number;
  model?: string;
  contextTokens?: number;
  /** True while the size comes from a compaction record, before the next reply measures it again. */
  compacted?: boolean;
  problem?: Problem;
  prs: PullRequest[];
}

export interface Session extends Details {
  key: string;
  name: string;
  folder: string;
  cwd: string;
  kind: string;
  status: Status;
  /** The raw state reported by the harness. */
  state: string;
  startedAt: number;
  subagents: number;
  needs?: string;
  waitingSince?: number;
  detail?: string;
  /** A command that opens the session, when there is one. */
  attach?: string;
  /** The session whose transcript this one continues, when it is not `key`. */
  transcriptId?: string;
}

/** The last part of a working directory. */
export const folderOf = (cwd: string) => cwd.split(/[\\/]/).findLast(Boolean) ?? cwd;

export interface Reported {
  kind: string;
  state?: string;
  status?: string;
  /** What a waiting session waits on, such as a permission prompt. Claude Code sets it only while it waits. */
  waitingFor?: string;
}

export function statusFor(reported: Reported, lastActive: number, now: number): Status {
  // A session that says what it waits on needs you, whatever its status says. `waitingFor` came in Claude Code
  // 2.1.162. Before 2.1.212, sandbox, MCP-input, and managed-settings prompts showed as working (see its CHANGELOG.md).
  if (reported.status === "waiting" || reported.waitingFor) return "needs";
  if (reported.status === "busy") return "working";
  if (reported.kind === "background") {
    if (reported.state === "blocked" || reported.state === "failed") return "needs";
    if (reported.state === "working" || reported.state === "running") return "working";
    if (reported.state === "done" || reported.state === "stopped") return "done";
  }
  return now - lastActive > PARKED_AFTER_MS ? "parked" : "recent";
}

/** Groups in status order. Whoever has waited longest comes first; the rest show the latest activity first. */
export function compareSessions(a: Session, b: Session): number {
  const group = STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status);
  if (group !== 0) return group;
  if (a.status === "needs") return (a.waitingSince ?? Infinity) - (b.waitingSince ?? Infinity) || 0;
  return (b.lastActivity ?? 0) - (a.lastActivity ?? 0);
}
