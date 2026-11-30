// Made-up records shared by the tests. Never copy real session data into this repository.
import type { Session } from "@/core/session.ts";

export const line = (record: object) => JSON.stringify(record);

export const assistant = (text: string, timestamp: string, extra: object = {}) =>
  line({ type: "assistant", timestamp, message: { content: [{ type: "text", text }] }, ...extra });

export const session = (over: Partial<Session> = {}): Session => ({
  key: "aaaaaaaa-0000",
  name: "demo",
  folder: "demo",
  cwd: "/work/demo",
  kind: "interactive",
  status: "recent",
  state: "idle",
  startedAt: 1000,
  subagents: 0,
  prs: [],
  ...over,
});
