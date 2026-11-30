// What each user and assistant record in a transcript says about the session.
import type { Details } from "@/core/session.ts";
import { clip, list, num, obj, type Obj, str } from "./json.ts";

export interface Draft {
  details: Details;
  /** When Claude last wrote text, used to tell whether a recap is still current. */
  replyAt: number;
}

function userText(record: Obj): string {
  const content = obj(record.message).content;
  if (typeof content === "string") return content;
  return list(content)
    .map((block) => (obj(block).type === "text" ? (str(obj(block).text) ?? "") : ""))
    .join("");
}

export function applyUser(draft: Draft, record: Obj): void {
  const text = userText(record);
  if (text.startsWith("[Request interrupted by user")) draft.details.problem = { kind: "interrupted" };
  else if (text && !record.isMeta && !text.startsWith("<")) draft.details.problem = undefined;
}

function applyBlocks(draft: Draft, blocks: Obj[], at: number): void {
  for (const block of blocks) {
    if (block.type === "text" && clip(block.text)) {
      draft.details.lastReply = clip(block.text);
      draft.replyAt = at;
    } else if (block.type === "tool_use") {
      draft.details.currentStep = clip(obj(block.input).description) ?? str(block.name);
    }
  }
}

function applyUsage(details: Details, message: Obj): void {
  const usage = obj(message.usage);
  if (!Object.keys(usage).length || message.model === "<synthetic>") return;
  const fields = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"];
  details.model = str(message.model);
  details.contextTokens = fields.reduce((total, field) => total + (num(usage[field]) ?? 0), 0);
  details.compacted = undefined;
}

export function applyAssistant(draft: Draft, record: Obj, at: number): void {
  const message = obj(record.message);
  const blocks = list(message.content).map(obj);
  applyBlocks(draft, blocks, at);
  if (record.isApiErrorMessage) {
    const text = clip(blocks.find((block) => block.type === "text")?.text);
    draft.details.problem = { kind: "error", text };
    return;
  }
  draft.details.problem = undefined;
  applyUsage(draft.details, message);
}
