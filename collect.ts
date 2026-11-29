// Gathers local Claude Code session data. Read-only.
// The session list comes from `claude agents --json`. The extra detail comes from files under ~/.claude, whose
// formats are undocumented, so every field from them is optional and a failure just leaves it out.

export type Bucket = "needs" | "working" | "idle" | "done";

export interface AgentEntry {
  id?: string;
  pid?: number;
  cwd: string;
  kind: string;
  startedAt: number;
  sessionId: string;
  name?: string;
  state?: string;
  status?: string;
  waitingFor?: string;
}

export interface PullRequest {
  url: string;
  label: string;
}

export interface Transcript {
  title?: string;
  lastPrompt?: string;
  lastReply?: string;
  recap?: string;
  currentStep?: string;
  lastActivity?: number;
  prs: PullRequest[];
}

export interface Session extends Transcript {
  key: string;
  name: string;
  folder: string;
  cwd: string;
  kind: string;
  bucket: Bucket;
  rawState: string;
  startedAt: number;
  needs?: string;
  detail?: string;
  attach?: string;
}

const TAIL_BYTES = 2 * 1024 * 1024;
const TEXT_LIMIT = 1500;

export function bucketFor(entry: Pick<AgentEntry, "kind" | "state" | "status">): Bucket {
  if (entry.status === "busy") return "working";
  if (entry.status === "waiting") return "needs";
  if (entry.kind !== "background") return "idle";
  if (entry.state === "blocked" || entry.state === "failed") return "needs";
  if (entry.state === "working" || entry.state === "running") return "working";
  if (entry.state === "done" || entry.state === "stopped") return "done";
  return "idle";
}

/**
 * What a changed file under ~/.claude affects: "list" means the session list or a status may differ, "detail" means
 * only a transcript grew. `relative` is the path below ~/.claude. Other files return undefined.
 */
export function changeKind(relative: string): "list" | "detail" | undefined {
  const path = relative.replaceAll("\\", "/").replace(/^\//, "");
  if (/^sessions\/\d+\.json$/.test(path) || /^jobs\/[^/]+\/state\.json$/.test(path)) return "list";
  if (/^projects\/[^/]+\/[^/]+\.jsonl$/.test(path)) return "detail";
}

function clip(text: unknown): string | undefined {
  if (typeof text !== "string" || !text.trim()) return undefined;
  const trimmed = text.trim();
  return trimmed.length > TEXT_LIMIT ? `${trimmed.slice(0, TEXT_LIMIT)}…` : trimmed;
}

export function parseTranscript(lines: string[]): Transcript {
  const titles: Record<string, string> = {};
  const prs = new Map<string, PullRequest>();
  const result: Transcript = { prs: [] };
  let replyAt = 0;
  let recapAt = 0;
  let recap: string | undefined;

  for (const line of lines) {
    // deno-lint-ignore no-explicit-any
    let record: any;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!record || record.isSidechain) continue;
    const at = Date.parse(record.timestamp ?? "") || 0;

    if (record.type === "custom-title") titles.custom = record.customTitle;
    else if (record.type === "agent-name") titles.agent = record.agentName;
    else if (record.type === "ai-title") titles.ai = record.aiTitle;
    else if (record.type === "last-prompt") result.lastPrompt = clip(record.lastPrompt) ?? result.lastPrompt;
    else if (record.type === "pr-link" && String(record.prUrl).startsWith("https://")) {
      prs.delete(record.prUrl); // re-insert so the most recently mentioned PR sorts last
      prs.set(record.prUrl, { url: record.prUrl, label: `${record.prRepository}#${record.prNumber}` });
    } else if (record.type === "system" && record.subtype === "away_summary") {
      recap = clip(String(record.content ?? "").replace(/\s*\([^()]*recaps in \/config\)\s*$/, ""));
      recapAt = at;
    } else if (record.type === "assistant" || record.type === "user") {
      if (at) result.lastActivity = at;
      if (record.type !== "assistant" || !Array.isArray(record.message?.content)) continue;
      for (const block of record.message.content) {
        if (block.type === "text" && clip(block.text)) {
          result.lastReply = clip(block.text);
          replyAt = at;
        } else if (block.type === "tool_use") {
          result.currentStep = clip(block.input?.description) ?? block.name;
        }
      }
    }
  }

  result.title = titles.custom || titles.agent || titles.ai || undefined;
  // A recap older than the latest reply describes an earlier point in the conversation.
  if (recap && recapAt >= replyAt) result.recap = recap;
  result.prs = [...prs.values()].slice(-4).reverse();
  return result;
}

async function readTail(path: string, size: number): Promise<string[]> {
  using file = await Deno.open(path);
  const start = Math.max(0, size - TAIL_BYTES);
  await file.seek(start, Deno.SeekMode.Start);
  const buffer = new Uint8Array(size - start);
  let filled = 0;
  while (filled < buffer.length) {
    const read = await file.read(buffer.subarray(filled));
    if (read === null) break;
    filled += read;
  }
  const lines = new TextDecoder().decode(buffer.subarray(0, filled)).split("\n");
  if (start > 0) lines.shift(); // first line is cut off
  return lines;
}

export function createCollector(claudeDir: string) {
  const transcriptPaths = new Map<string, string>();
  const parsed = new Map<string, { stamp: string; value: Transcript }>();

  async function findTranscript(sessionId: string): Promise<string | undefined> {
    const known = transcriptPaths.get(sessionId);
    if (known) return known;
    if (!/^[0-9a-f-]+$/i.test(sessionId)) return undefined;
    for await (const project of Deno.readDir(`${claudeDir}/projects`)) {
      if (!project.isDirectory) continue;
      const path = `${claudeDir}/projects/${project.name}/${sessionId}.jsonl`;
      try {
        await Deno.stat(path);
        transcriptPaths.set(sessionId, path);
        return path;
      } catch (error) {
        if (!(error instanceof Deno.errors.NotFound)) throw error;
      }
    }
  }

  async function readTranscript(sessionId: string): Promise<Transcript> {
    try {
      const path = await findTranscript(sessionId);
      if (!path) return { prs: [] };
      const info = await Deno.stat(path);
      const stamp = `${info.size}:${info.mtime?.getTime()}`;
      const cached = parsed.get(path);
      if (cached?.stamp === stamp) return cached.value;
      const value = parseTranscript(await readTail(path, info.size));
      parsed.set(path, { stamp, value });
      return value;
    } catch (error) {
      console.warn(`transcript ${sessionId}: ${error}`);
      return { prs: [] };
    }
  }

  async function readJob(id: string | undefined) {
    if (!id || !/^[0-9a-f]+$/i.test(id)) return undefined;
    try {
      return JSON.parse(await Deno.readTextFile(`${claudeDir}/jobs/${id}/state.json`));
    } catch {
      return undefined;
    }
  }

  async function listAgents(): Promise<AgentEntry[]> {
    const { success, stdout, stderr } = await new Deno.Command("claude", { args: ["agents", "--json", "--all"] })
      .output();
    if (!success) throw new Error(`claude agents failed: ${new TextDecoder().decode(stderr).slice(0, 500)}`);
    return JSON.parse(new TextDecoder().decode(stdout));
  }

  let entries: AgentEntry[] | undefined;

  /** Running the CLI takes a few hundred milliseconds, so skip it when only transcripts changed. */
  return async function collect(refreshList: boolean): Promise<Session[]> {
    if (refreshList || !entries) entries = await listAgents();
    return await Promise.all(entries.map(async (entry): Promise<Session> => {
      const job = entry.kind === "background" ? await readJob(entry.id) : undefined;
      const transcript = await readTranscript(job?.resumeSessionId ?? entry.sessionId);
      const bucket = bucketFor(entry);
      return {
        ...transcript,
        key: entry.sessionId,
        name: entry.name ?? entry.sessionId.slice(0, 8),
        folder: entry.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? entry.cwd,
        cwd: entry.cwd,
        kind: entry.kind,
        bucket,
        rawState: entry.state ?? entry.status ?? "unknown",
        startedAt: entry.startedAt,
        lastActivity: transcript.lastActivity ?? (Date.parse(job?.updatedAt ?? "") || undefined),
        needs: bucket === "needs" ? clip(job?.needs) ?? clip(entry.waitingFor) : undefined,
        detail: clip(job?.output?.result) ?? clip(job?.detail),
        attach: entry.kind === "background" && entry.id ? `claude attach ${entry.id}` : undefined,
      };
    }));
  };
}
