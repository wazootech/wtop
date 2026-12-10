// Made-up sessions for the README screenshots. Every id, folder, repository, and line of text here is invented; never
// copy real session data into this repository.
import type { Session } from "@/core/session.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** demoSessions returns one or more sessions in each status, with times relative to `now`. */
export function demoSessions(now: number): Session[] {
  const base = (n: number, folder: string, over: Partial<Session>): Session => ({
    key: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4222-8333-444444444444`,
    name: folder,
    folder,
    cwd: `/work/${folder}`,
    kind: "interactive",
    status: "recent",
    state: "idle",
    startedAt: now - 3 * HOUR,
    subagents: 0,
    prs: [],
    ...over,
  });
  return [
    base(1, "garden-api", {
      status: "needs",
      state: "waiting",
      title: "Add rate limits to the upload route",
      needs: "approve: bun test",
      waitingSince: now - 4 * MINUTE,
      lastActivity: now - 4 * MINUTE,
      lastReply: "The limiter is in place. I'd like to run the tests before opening the pull request.",
      model: "claude-opus-5-5",
      contextTokens: 61_000,
    }),
    base(2, "garden-web", {
      status: "working",
      state: "busy",
      title: "Move the settings page to the new form components",
      currentStep: "Updating the profile form",
      lastActivity: now - 20_000,
      subagents: 2,
      model: "claude-sonnet-5-5",
      contextTokens: 112_000,
    }),
    base(3, "garden-docs", {
      kind: "background",
      status: "working",
      state: "running",
      title: "Check every docs link",
      currentStep: "Checked 140 of 212 pages",
      lastActivity: now - 50_000,
    }),
    base(4, "garden-cli", {
      title: "Fix the --json output for empty lists",
      recap: "Empty lists now print [] instead of nothing.",
      nextStep: "Review and merge the pull request",
      lastActivity: now - 35 * MINUTE,
      prs: [{ url: "https://github.com/example/garden-cli/pull/42", label: "example/garden-cli#42" }],
    }),
    base(5, "garden-infra", {
      title: "Draft the backup runbook",
      recap: "Wrote the restore steps; the retention policy is still open.",
      lastActivity: now - 2 * HOUR,
    }),
    base(6, "garden-mobile", {
      status: "parked",
      title: "Try the new image cache",
      lastActivity: now - 3 * 24 * HOUR,
    }),
    base(7, "garden-api", {
      kind: "background",
      status: "done",
      state: "done",
      title: "Nightly dependency update",
      recap: "Opened a pull request with 6 updates.",
      lastActivity: now - 7 * HOUR,
      prs: [{ url: "https://github.com/example/garden-api/pull/88", label: "example/garden-api#88" }],
    }),
  ];
}
