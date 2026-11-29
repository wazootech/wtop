import { bucketFor, changeKind, parseTranscript } from "./collect.ts";

function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

const reply = (text: string, timestamp: string, isSidechain = false) =>
  JSON.stringify({ type: "assistant", isSidechain, timestamp, message: { content: [{ type: "text", text }] } });
const recap = (content: string, timestamp: string) =>
  JSON.stringify({ type: "system", subtype: "away_summary", content, timestamp });

Deno.test("sorts sessions into buckets", () => {
  equal(bucketFor({ kind: "interactive", status: "idle" }), "idle");
  equal(bucketFor({ kind: "interactive", status: "busy" }), "working");
  equal(bucketFor({ kind: "interactive", status: "waiting" }), "needs");
  equal(bucketFor({ kind: "background", state: "blocked" }), "needs");
  equal(bucketFor({ kind: "background", state: "done" }), "done");
  equal(bucketFor({ kind: "background", state: "done", status: "busy" }), "working");
});

Deno.test("knows which file changes matter", () => {
  equal(changeKind("\\sessions\\123.json"), "list");
  equal(changeKind("/jobs/ab12/state.json"), "list");
  equal(changeKind("/projects/p/abc.jsonl"), "detail");
  equal(changeKind("/jobs/ab12/state.json.tmp.9f"), undefined);
  equal(changeKind("/projects/p/abc/subagents/agent.jsonl"), undefined);
  equal(changeKind("/sessions/123.abc.key"), undefined);
});

Deno.test("keeps a recap only while it is newer than the last reply", () => {
  const first = reply("one", "2026-01-01T00:00:00Z");
  const summary = recap("summary", "2026-01-01T00:05:00Z");
  equal(parseTranscript([first, summary]).recap, "summary");
  equal(parseTranscript([first, summary, reply("two", "2026-01-01T00:10:00Z")]).recap, undefined);
});

Deno.test("ignores subagent replies and bad lines, and lists each pull request once", () => {
  const pr = (prNumber: number) =>
    JSON.stringify({ type: "pr-link", prNumber, prRepository: "o/r", prUrl: `https://example.com/${prNumber}` });
  const result = parseTranscript([
    "{cut off",
    reply("main", "2026-01-01T00:00:00Z"),
    reply("subagent", "2026-01-01T00:01:00Z", true),
    pr(1),
    pr(2),
    pr(1),
  ]);
  equal(result.lastReply, "main");
  equal(result.prs.map((p) => p.label), ["o/r#1", "o/r#2"]);
});
