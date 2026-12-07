import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { parseAgents } from "@/claude/agents.ts";
import { diffSessions } from "@/core/changes.ts";
import { createCollector } from "@/core/collect.ts";
import { compareSessions, PARKED_AFTER_MS, statusFor } from "@/core/session.ts";
import { assistant, line, session } from "./records.ts";

test("groups sessions by status", () => {
  const now = 10 * PARKED_AFTER_MS;
  const fresh = now - 1000;
  const old = now - PARKED_AFTER_MS - 1;
  expect(statusFor({ kind: "interactive", status: "idle" }, fresh, now)).toBe("recent");
  expect(statusFor({ kind: "interactive", status: "idle" }, old, now)).toBe("parked");
  expect(statusFor({ kind: "interactive", status: "busy" }, old, now)).toBe("working");
  expect(statusFor({ kind: "interactive", status: "waiting" }, old, now)).toBe("needs");
  expect(statusFor({ kind: "background", state: "blocked" }, old, now)).toBe("needs");
  expect(statusFor({ kind: "background", state: "done" }, old, now)).toBe("done");
  expect(statusFor({ kind: "background", state: "done", status: "busy" }, old, now)).toBe("working");
  // A sandbox, MCP-input, or managed-settings prompt: older Claude Code reported it as busy, with waitingFor set.
  expect(statusFor({ kind: "interactive", status: "busy", waitingFor: "MCP input" }, old, now)).toBe("needs");
  expect(statusFor({ kind: "background", state: "running", waitingFor: "sandbox" }, old, now)).toBe("needs");
  expect(statusFor({ kind: "interactive", status: "busy", waitingFor: "" }, old, now)).toBe("working");
});

test("orders waiting sessions oldest first and the rest newest first", () => {
  const sorted = [
    session({ key: "old", lastActivity: 1 }),
    session({ key: "new", lastActivity: 2 }),
    session({ key: "waited-less", status: "needs", waitingSince: 20 }),
    session({ key: "waited-more", status: "needs", waitingSince: 10 }),
  ].sort(compareSessions);
  expect(sorted.map((s) => s.key)).toEqual(["waited-more", "waited-less", "new", "old"]);
});

test("reports new, changed and removed sessions", () => {
  const a = session({ key: "a" });
  const b = session({ key: "b", status: "needs", needs: "permission" });
  expect(diffSessions([a, b], [a, b])).toEqual([]);
  expect(diffSessions([b], [{ ...b, needs: undefined }])).toEqual([]);
  expect(diffSessions([b], [{ ...b, needs: "an answer" }]).map((c) => c.event)).toEqual(["changed"]);
  expect(diffSessions([a], [{ ...a, status: "working" }])[0]).toMatchObject({ previousStatus: "recent" });
  expect(diffSessions([a], [b]).map((c) => [c.event, c.session.key])).toEqual([
    ["added", "b"],
    ["removed", "a"],
  ]);
});

test("skips session list entries it cannot identify", () => {
  expect(parseAgents([{ sessionId: "abc", cwd: "/w", kind: "interactive" }, { cwd: "/x" }, null])).toHaveLength(1);
  expect(parseAgents({ not: "a list" })).toEqual([]);
});

test("builds a waiting background session from its files", async () => {
  const dir = await mkdtemp(`${tmpdir()}/wtop-`);
  const id = "abcd1234";
  const sessionId = `${id}-0000`;
  try {
    await mkdir(`${dir}/jobs/${id}`, { recursive: true });
    await mkdir(`${dir}/projects/demo/${sessionId}/subagents`, { recursive: true });
    await Bun.write(`${dir}/jobs/${id}/state.json`, line({ needs: "approve the plan" }));
    await Bun.write(`${dir}/jobs/${id}/timeline.jsonl`, line({ at: "2026-01-01T00:00:00Z", state: "blocked" }));
    await Bun.write(`${dir}/projects/demo/${sessionId}.jsonl`, assistant("Plan ready.", "2026-01-01T00:00:00Z"));
    await Bun.write(`${dir}/projects/demo/${sessionId}/subagents/agent-1.jsonl`, "");
    const entry = { sessionId, id, cwd: "/work/demo", kind: "background", state: "blocked", startedAt: 1 };
    const [result] = await createCollector(dir, async () => [entry])(true);
    expect(result).toMatchObject({ status: "needs", needs: "approve the plan", folder: "demo", subagents: 1 });
    expect(result).toMatchObject({ lastReply: "Plan ready.", attach: `claude attach ${id}` });
    expect(result?.waitingSince).toBe(Date.parse("2026-01-01T00:00:00Z"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
