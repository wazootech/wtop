// Reads a session transcript, one JSON record per line.
import type { Details, PullRequest } from "@/core/session.ts";
import { clip, num, obj, type Obj, parseLine, str, time } from "./json.ts";
import { applyAssistant, applyUser, type Draft } from "./messages.ts";
import { splitRecap } from "./recap.ts";

interface Transcript extends Draft {
  titles: { custom?: string; agent?: string; ai?: string };
  prs: Map<string, PullRequest>;
  recap?: string;
  recapAt: number;
}

function applyPullRequest(transcript: Transcript, record: Obj): void {
  const url = str(record.prUrl);
  if (!url?.startsWith("https://")) return;
  transcript.prs.delete(url); // re-insert so the most recently mentioned pull request sorts last
  transcript.prs.set(url, { url, label: `${str(record.prRepository)}#${num(record.prNumber)}` });
}

function applySystem(transcript: Transcript, record: Obj, at: number): void {
  if (record.subtype === "away_summary") {
    const content = str(record.content) ?? "";
    transcript.recap = clip(content.replace(/\s*\([^()]*recaps in \/config\)\s*$/, ""));
    transcript.recapAt = at;
  } else if (record.subtype === "compact_boundary") {
    transcript.details.contextTokens = num(obj(record.compactMetadata).postTokens);
    transcript.details.compacted = true;
  }
}

function apply(transcript: Transcript, record: Obj): void {
  const at = time(record.timestamp) ?? 0;
  if (at && (record.type === "user" || record.type === "assistant")) transcript.details.lastActivity = at;
  if (record.type === "custom-title") transcript.titles.custom = str(record.customTitle);
  else if (record.type === "agent-name") transcript.titles.agent = str(record.agentName);
  else if (record.type === "ai-title") transcript.titles.ai = str(record.aiTitle);
  else if (record.type === "last-prompt") {
    transcript.details.lastPrompt = clip(record.lastPrompt) ?? transcript.details.lastPrompt;
  } else if (record.type === "pr-link") applyPullRequest(transcript, record);
  else if (record.type === "system") applySystem(transcript, record, at);
  else if (record.type === "user") applyUser(transcript, record);
  else if (record.type === "assistant") applyAssistant(transcript, record, at);
}

export function parseTranscript(lines: string[]): Details {
  const transcript: Transcript = { details: { prs: [] }, titles: {}, prs: new Map(), replyAt: 0, recapAt: 0 };
  for (const line of lines) {
    const record = parseLine(line);
    if (record && !record.isSidechain) apply(transcript, record);
  }
  const { details, titles, recap } = transcript;
  details.title = titles.custom || titles.agent || titles.ai || undefined;
  // A recap older than the latest reply describes an earlier point in the conversation.
  if (recap && transcript.recapAt >= transcript.replyAt) Object.assign(details, splitRecap(recap));
  details.prs = [...transcript.prs.values()].slice(-4).reverse();
  return details;
}
