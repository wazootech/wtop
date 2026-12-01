// Builds session records from the Claude Code session list and its local files. Read-only.
import { homedir } from "node:os";
import { type AgentEntry, listAgents } from "@/claude/agents.ts";
import { countSubagents, createTranscripts } from "@/claude/files.ts";
import { type Job, readJob } from "@/claude/jobs.ts";
import { clip, num, obj, type Obj, readJson, str, time } from "@/claude/json.ts";
import { type Details, folderOf, type Session, statusFor } from "./session.ts";

export const defaultClaudeDir = () => process.env.CLAUDE_CONFIG_DIR || `${homedir()}/.claude`;

interface Sources {
  entry: AgentEntry;
  job?: Job;
  /** The running process's own record, for interactive sessions. */
  live?: Obj;
  details: Details;
  subagents: number;
  transcriptId: string;
}

function toSession({ entry, job, live, details, subagents, transcriptId }: Sources, now: number): Session {
  const lastActivity = details.lastActivity ?? job?.lastAt ?? time(job?.state.updatedAt);
  const statusSince = num(live?.statusUpdatedAt);
  const status = statusFor(entry, lastActivity ?? statusSince ?? entry.startedAt, now);
  const waiting = status === "needs";
  return {
    ...details,
    lastActivity,
    key: entry.sessionId,
    name: entry.name ?? entry.sessionId.slice(0, 8),
    folder: folderOf(entry.cwd),
    cwd: entry.cwd,
    kind: entry.kind,
    status,
    state: entry.state ?? entry.status ?? "unknown",
    startedAt: entry.startedAt,
    subagents,
    needs: waiting ? (clip(job?.state.needs) ?? clip(entry.waitingFor)) : undefined,
    waitingSince: waiting ? (job?.waitingSince ?? statusSince ?? lastActivity) : undefined,
    detail: clip(obj(job?.state.output).result) ?? clip(job?.state.detail),
    attach: entry.kind === "background" && entry.id ? `claude attach ${entry.id}` : undefined,
    transcriptId: transcriptId === entry.sessionId ? undefined : transcriptId,
  };
}

export type Collect = (refreshList: boolean) => Promise<Session[]>;

export function createCollector(claudeDir: string, list: () => Promise<AgentEntry[]> = listAgents): Collect {
  const transcripts = createTranscripts(claudeDir);
  let entries: AgentEntry[] | undefined;

  async function gather(entry: AgentEntry): Promise<Sources> {
    const job = entry.kind === "background" ? await readJob(claudeDir, entry.id) : undefined;
    const live = entry.pid ? await readJson(`${claudeDir}/sessions/${entry.pid}.json`) : undefined;
    const transcriptId = str(job?.state.resumeSessionId) ?? entry.sessionId;
    const path = await transcripts.find(transcriptId);
    const details = await transcripts.read(path);
    return { entry, job, live, details, subagents: path ? await countSubagents(path) : 0, transcriptId };
  }

  /** Listing sessions takes a few hundred milliseconds, so skip it when only transcripts changed. */
  return async (refreshList) => {
    if (refreshList || !entries) entries = await list();
    const now = Date.now();
    return await Promise.all(entries.map(async (entry) => toSession(await gather(entry), now)));
  };
}
