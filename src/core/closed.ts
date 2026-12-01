// Recently closed sessions: transcripts of interactive sessions that no listed session owns. Read-only: wtop shows the
// command that resumes one and never runs it.
import { type ClosedTranscript, createClosedTranscripts } from "@/claude/closed.ts";
import { type Details, folderOf, type Session } from "./session.ts";
import { runIn, type ShellCommands } from "./shell.ts";

/** Claude Code deletes transcripts older than 30 days by default, so that is how far back wtop looks unless asked. */
export const DEFAULT_SINCE_MS = 30 * 24 * 60 * 60 * 1000;

export interface ClosedSession extends Details {
  key: string;
  folder: string;
  cwd: string;
  /** `claude --resume <id>`, to run in `cwd`. */
  resume: string;
  /** The same command after changing to `cwd`, quoted for each shell. Missing when `cwd` cannot be shown safely. */
  resumeIn?: ShellCommands;
}

/** Lists closed sessions active within the last `sinceMs`, newest first. `owners` are the sessions listed now. */
export type CollectClosed = (owners: Session[], sinceMs: number) => Promise<ClosedSession[]>;

/** Only what a row shows. The web view sends every update in full, so closed sessions leave conversation text out. */
export function withoutText({ key, title, folder, cwd, lastActivity, prs, resume, resumeIn }: ClosedSession) {
  return { key, title, folder, cwd, lastActivity, prs, resume, resumeIn };
}

function toClosed({ id, cwd, details }: ClosedTranscript): ClosedSession[] {
  if (!/^[0-9a-f-]+$/i.test(id)) return [];
  const resume = `claude --resume ${id}`;
  return [{ ...details, key: id, folder: folderOf(cwd), cwd, resume, resumeIn: runIn(cwd, resume) }];
}

export function createClosedCollector(claudeDir: string): CollectClosed {
  const transcripts = createClosedTranscripts(claudeDir);
  return async (owners, sinceMs) => {
    const owned = new Set(
      owners.flatMap((session) => [session.key, session.transcriptId ?? session.key].map((id) => id.toLowerCase())),
    );
    const found = await transcripts(Date.now() - sinceMs);
    return found
      .filter((transcript) => !owned.has(transcript.id))
      .flatMap(toClosed)
      .sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
  };
}
