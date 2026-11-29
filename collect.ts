// Gathers local Claude Code session data. Read-only.
// The session list comes from `claude agents --json`. The extra detail comes from files under ~/.claude, whose
// formats are undocumented, so every field from them is optional and a failure just leaves it out.
import { readdir, stat } from "node:fs/promises";

export type Bucket = "needs" | "working" | "recent" | "parked" | "done";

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

/** Why the last turn did not finish normally. */
export interface Problem {
  kind: "interrupted" | "error";
  text?: string;
}

export interface Transcript {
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

export interface Session extends Transcript {
  key: string;
  name: string;
  folder: string;
  cwd: string;
  kind: string;
  bucket: Bucket;
  rawState: string;
  startedAt: number;
  subagents: number;
  needs?: string;
  waitingSince?: number;
  detail?: string;
  attach?: string;
}

export const PARKED_AFTER_MS = 24 * 60 * 60 * 1000;
const TAIL_BYTES = 2 * 1024 * 1024;
const TEXT_LIMIT = 1500;

export function bucketFor(
  entry: Pick<AgentEntry, "kind" | "state" | "status">,
  lastActive: number,
  now: number,
): Bucket {
  if (entry.status === "busy") return "working";
  if (entry.status === "waiting") return "needs";
  if (entry.kind === "background") {
    if (entry.state === "blocked" || entry.state === "failed") return "needs";
    if (entry.state === "working" || entry.state === "running") return "working";
    if (entry.state === "done" || entry.state === "stopped") return "done";
  }
  return now - lastActive > PARKED_AFTER_MS ? "parked" : "recent";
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

// A sentence that opens with "Next," or "Next step:", and the looser "so next you ..." in the middle of one.
const LEADING_NEXT = /^next(?:\s+(?:step|action))?(?:\s*[,:]|\s+is\b)\s*/i;
const INLINE_NEXT = /\bnext(?:\s+(?:step|action))?(?:\s*[,:]|\s+is\b|(?=\s+(?:you|i|we)\b))\s*/i;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Pulls the next step out of a recap. The recap keeps whatever is not shown as the next step. */
export function splitRecap(recap: string): { recap?: string; nextStep?: string } {
  const sentences = recap.split(/(?<=[.!?])\s+/);
  const index = sentences.findLastIndex((sentence) => LEADING_NEXT.test(sentence));
  if (index >= 0) {
    const step = sentences.slice(index).join(" ").replace(LEADING_NEXT, "");
    return { recap: sentences.slice(0, index).join(" ") || undefined, nextStep: capitalize(step) };
  }
  const inline = INLINE_NEXT.exec(recap);
  const step = inline ? recap.slice(inline.index + inline[0].length).trim() : "";
  return step ? { recap, nextStep: capitalize(step) } : { recap };
}

// biome-ignore lint/suspicious/noExplicitAny: transcript records have no published type
type Json = any;

function parseLine(line: string): Json {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

function userText(record: Json): string {
  const content = record.message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block: Json) => (block.type === "text" ? block.text : "")).join("");
}

export function parseTranscript(lines: string[]): Transcript {
  const titles: Record<string, string> = {};
  const prs = new Map<string, PullRequest>();
  const result: Transcript = { prs: [] };
  let replyAt = 0;
  let recapAt = 0;
  let recap: string | undefined;

  for (const line of lines) {
    const record = parseLine(line);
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
    } else if (record.type === "system" && record.subtype === "compact_boundary") {
      result.contextTokens = record.compactMetadata?.postTokens;
      result.compacted = true;
    } else if (record.type === "user") {
      if (at) result.lastActivity = at;
      const text = userText(record);
      if (text.startsWith("[Request interrupted by user")) result.problem = { kind: "interrupted" };
      else if (text && !record.isMeta && !text.startsWith("<")) result.problem = undefined;
    } else if (record.type === "assistant") {
      if (at) result.lastActivity = at;
      const blocks: Json[] = Array.isArray(record.message?.content) ? record.message.content : [];
      for (const block of blocks) {
        if (block.type === "text" && clip(block.text)) {
          result.lastReply = clip(block.text);
          replyAt = at;
        } else if (block.type === "tool_use") {
          result.currentStep = clip(block.input?.description) ?? block.name;
        }
      }
      if (record.isApiErrorMessage) {
        result.problem = { kind: "error", text: clip(blocks.find((block) => block.type === "text")?.text) };
        continue;
      }
      result.problem = undefined;
      const usage = record.message?.usage;
      if (usage && record.message.model !== "<synthetic>") {
        result.model = record.message.model;
        result.compacted = undefined;
        result.contextTokens =
          (usage.input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0) +
          (usage.output_tokens ?? 0);
      }
    }
  }

  result.title = titles.custom || titles.agent || titles.ai || undefined;
  // A recap older than the latest reply describes an earlier point in the conversation.
  if (recap && recapAt >= replyAt) Object.assign(result, splitRecap(recap));
  result.prs = [...prs.values()].slice(-4).reverse();
  return result;
}

/** Reads a background job's timeline: when it last changed, and since when it has been waiting. */
export function parseTimeline(lines: string[]): { lastAt?: number; waitingSince?: number } {
  const events = lines.map(parseLine).filter((event) => Date.parse(event?.at ?? ""));
  let waitingSince: number | undefined;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].state !== "blocked" && events[i].state !== "failed") break;
    waitingSince = Date.parse(events[i].at);
  }
  const last = events.at(-1);
  return { lastAt: last ? Date.parse(last.at) : undefined, waitingSince };
}

async function readTail(path: string, size: number): Promise<string[]> {
  const start = Math.max(0, size - TAIL_BYTES);
  const lines = (await Bun.file(path).slice(start, size).text()).split("\n");
  if (start > 0) lines.shift(); // first line is cut off
  return lines;
}

async function readJson(path: string): Promise<Json> {
  try {
    return await Bun.file(path).json();
  } catch {
    return undefined;
  }
}

async function countSubagents(transcriptPath: string): Promise<number> {
  try {
    const names = await readdir(`${transcriptPath.replace(/\.jsonl$/, "")}/subagents`, { recursive: true });
    return names.filter((name) => /(^|[\\/])agent-[^\\/]+\.jsonl$/.test(name)).length;
  } catch {
    return 0; // most sessions have no subagent folder
  }
}

export function createCollector(claudeDir: string) {
  const transcriptPaths = new Map<string, string>();
  const parsed = new Map<string, { stamp: string; value: Transcript }>();

  async function findTranscript(sessionId: string): Promise<string | undefined> {
    const known = transcriptPaths.get(sessionId);
    if (known) return known;
    if (!/^[0-9a-f-]+$/i.test(sessionId)) return undefined;
    for (const project of await readdir(`${claudeDir}/projects`, { withFileTypes: true })) {
      if (!project.isDirectory()) continue;
      const path = `${claudeDir}/projects/${project.name}/${sessionId}.jsonl`;
      if (await Bun.file(path).exists()) {
        transcriptPaths.set(sessionId, path);
        return path;
      }
    }
  }

  async function readTranscript(path: string | undefined): Promise<Transcript> {
    if (!path) return { prs: [] };
    try {
      const info = await stat(path);
      const stamp = `${info.size}:${info.mtimeMs}`;
      const cached = parsed.get(path);
      if (cached?.stamp === stamp) return cached.value;
      const value = parseTranscript(await readTail(path, info.size));
      parsed.set(path, { stamp, value });
      return value;
    } catch (error) {
      console.warn(`transcript ${path}: ${error}`);
      return { prs: [] };
    }
  }

  async function readJob(id: string | undefined) {
    if (!id || !/^[0-9a-f]+$/i.test(id)) return undefined;
    const folder = `${claudeDir}/jobs/${id}`;
    const timeline = Bun.file(`${folder}/timeline.jsonl`);
    const lines = (await timeline.exists()) ? (await timeline.text()).split("\n") : [];
    return { state: await readJson(`${folder}/state.json`), ...parseTimeline(lines) };
  }

  async function listAgents(): Promise<AgentEntry[]> {
    const child = Bun.spawn(["claude", "agents", "--json", "--all"], {
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) throw new Error(`claude agents failed: ${stderr.slice(0, 500)}`);
    return JSON.parse(stdout);
  }

  let entries: AgentEntry[] | undefined;

  /** Running the CLI takes a few hundred milliseconds, so skip it when only transcripts changed. */
  return async function collect(refreshList: boolean): Promise<Session[]> {
    if (refreshList || !entries) entries = await listAgents();
    const now = Date.now();
    return await Promise.all(
      entries.map(async (entry): Promise<Session> => {
        const job = entry.kind === "background" ? await readJob(entry.id) : undefined;
        const live = entry.pid ? await readJson(`${claudeDir}/sessions/${entry.pid}.json`) : undefined;
        const path = await findTranscript(job?.state?.resumeSessionId ?? entry.sessionId).catch(() => undefined);
        const transcript = await readTranscript(path);
        const lastActivity =
          transcript.lastActivity ?? job?.lastAt ?? (Date.parse(job?.state?.updatedAt ?? "") || undefined);
        const bucket = bucketFor(entry, lastActivity ?? live?.statusUpdatedAt ?? entry.startedAt, now);
        const waiting = bucket === "needs";
        return {
          ...transcript,
          lastActivity,
          key: entry.sessionId,
          name: entry.name ?? entry.sessionId.slice(0, 8),
          folder: entry.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? entry.cwd,
          cwd: entry.cwd,
          kind: entry.kind,
          bucket,
          rawState: entry.state ?? entry.status ?? "unknown",
          startedAt: entry.startedAt,
          subagents: path ? await countSubagents(path) : 0,
          needs: waiting ? (clip(job?.state?.needs) ?? clip(entry.waitingFor)) : undefined,
          waitingSince: waiting ? (job?.waitingSince ?? live?.statusUpdatedAt ?? lastActivity) : undefined,
          detail: clip(job?.state?.output?.result) ?? clip(job?.state?.detail),
          attach: entry.kind === "background" && entry.id ? `claude attach ${entry.id}` : undefined,
        };
      }),
    );
  };
}
