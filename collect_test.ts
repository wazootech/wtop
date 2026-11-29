import { expect, test } from "bun:test";
import { bucketFor, changeKind, PARKED_AFTER_MS, parseTimeline, parseTranscript, splitRecap } from "./collect.ts";

const line = (record: object) => JSON.stringify(record);
const reply = (text: string, timestamp: string, extra: object = {}) =>
  line({ type: "assistant", timestamp, message: { content: [{ type: "text", text }] }, ...extra });
const prompt = (content: string, timestamp: string) => line({ type: "user", timestamp, message: { content } });
const recap = (content: string, timestamp: string) =>
  line({ type: "system", subtype: "away_summary", content, timestamp });

test("sorts sessions into buckets", () => {
  const now = 10 * PARKED_AFTER_MS;
  const fresh = now - 1000;
  const old = now - PARKED_AFTER_MS - 1;
  expect(bucketFor({ kind: "interactive", status: "idle" }, fresh, now)).toBe("recent");
  expect(bucketFor({ kind: "interactive", status: "idle" }, old, now)).toBe("parked");
  expect(bucketFor({ kind: "interactive", status: "busy" }, old, now)).toBe("working");
  expect(bucketFor({ kind: "interactive", status: "waiting" }, old, now)).toBe("needs");
  expect(bucketFor({ kind: "background", state: "blocked" }, old, now)).toBe("needs");
  expect(bucketFor({ kind: "background", state: "done" }, old, now)).toBe("done");
  expect(bucketFor({ kind: "background", state: "done", status: "busy" }, old, now)).toBe("working");
});

test("knows which file changes matter", () => {
  expect(changeKind("sessions\\123.json")).toBe("list");
  expect(changeKind("jobs/ab12/state.json")).toBe("list");
  expect(changeKind("projects/p/abc.jsonl")).toBe("detail");
  expect(changeKind("jobs/ab12/state.json.tmp.9f")).toBeUndefined();
  expect(changeKind("projects/p/abc/subagents/agent.jsonl")).toBeUndefined();
  expect(changeKind("sessions/123.abc.key")).toBeUndefined();
});

test("pulls the next step out of a recap", () => {
  expect(splitRecap("The audit is done. Next, decide on fixes. Don't merge #170 yet.")).toEqual({
    recap: "The audit is done.",
    nextStep: "Decide on fixes. Don't merge #170 yet.",
  });
  expect(splitRecap("Next action: set the secret.")).toEqual({ recap: undefined, nextStep: "Set the secret." });
  const inline = "The bug is fixed in PR #2, so next you review it.";
  expect(splitRecap(inline)).toEqual({ recap: inline, nextStep: "You review it." });
  const unrelated = "The Next.js build passes. We're waiting on you.";
  expect(splitRecap(unrelated)).toEqual({ recap: unrelated });
});

test("keeps a recap only while it is newer than the last reply", () => {
  const first = reply("one", "2026-01-01T00:00:00Z");
  const summary = recap("summary", "2026-01-01T00:05:00Z");
  expect(parseTranscript([first, summary]).recap).toBe("summary");
  expect(parseTranscript([first, summary, reply("two", "2026-01-01T00:10:00Z")]).recap).toBeUndefined();
});

test("ignores subagent replies and bad lines, and lists each pull request once", () => {
  const pr = (prNumber: number) =>
    line({ type: "pr-link", prNumber, prRepository: "o/r", prUrl: `https://example.com/${prNumber}` });
  const result = parseTranscript([
    "{cut off",
    reply("main", "2026-01-01T00:00:00Z"),
    reply("subagent", "2026-01-01T00:01:00Z", { isSidechain: true }),
    pr(1),
    pr(2),
    pr(1),
  ]);
  expect(result.lastReply).toBe("main");
  expect(result.prs.map((p) => p.label)).toEqual(["o/r#1", "o/r#2"]);
});

test("reports the model and context size, including right after compaction", () => {
  const usage = { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 10 };
  const answered = line({ type: "assistant", message: { model: "claude-x", usage, content: [] } });
  expect(parseTranscript([answered])).toMatchObject({ model: "claude-x", contextTokens: 1112 });
  const boundary = line({ type: "system", subtype: "compact_boundary", compactMetadata: { postTokens: 20 } });
  expect(parseTranscript([answered, boundary])).toMatchObject({ contextTokens: 20, compacted: true });
  expect(parseTranscript([answered, boundary, answered])).toMatchObject({ contextTokens: 1112 });
  expect(parseTranscript([answered, boundary, answered]).compacted).toBeUndefined();
});

test("flags an interrupted or failed turn until the session moves on", () => {
  const stopped = prompt("[Request interrupted by user]", "2026-01-01T00:00:00Z");
  const failed = reply("API Error: offline", "2026-01-01T00:01:00Z", { isApiErrorMessage: true });
  expect(parseTranscript([stopped]).problem).toEqual({ kind: "interrupted" });
  expect(parseTranscript([failed]).problem).toEqual({ kind: "error", text: "API Error: offline" });
  expect(parseTranscript([stopped, prompt("go on", "2026-01-01T00:02:00Z")]).problem).toBeUndefined();
  expect(parseTranscript([failed, reply("done", "2026-01-01T00:03:00Z")]).problem).toBeUndefined();
});

test("finds when a job started waiting", () => {
  const event = (at: string, state: string) => line({ at, state });
  const waiting = parseTimeline([
    event("2026-01-01T00:00:00Z", "blocked"),
    event("2026-01-02T00:00:00Z", "working"),
    event("2026-01-03T00:00:00Z", "blocked"),
    event("2026-01-04T00:00:00Z", "blocked"),
    "",
  ]);
  expect(waiting.waitingSince).toBe(Date.parse("2026-01-03T00:00:00Z"));
  expect(waiting.lastAt).toBe(Date.parse("2026-01-04T00:00:00Z"));
  expect(parseTimeline([event("2026-01-01T00:00:00Z", "done")]).waitingSince).toBeUndefined();
});
