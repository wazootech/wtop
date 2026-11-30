// Everything about one session, as labelled lines. Used by `wtop show` and the live view.
import type { Session } from "@/core/session.ts";
import { age, plain } from "./text.ts";

export function describe(session: Session, now: number): string[] {
  const facts: [string, string | number | undefined][] = [
    ["Title", session.title],
    ["Name", session.name],
    ["Id", session.key],
    ["Status", `${session.status} (${session.state})`],
    ["Folder", session.cwd],
    ["Active", session.lastActivity ? `${age(session.lastActivity, now)} ago` : undefined],
    ["Waiting", session.waitingSince ? age(session.waitingSince, now) : undefined],
    ["Model", session.model],
    ["Context", session.contextTokens],
    ["Subagents", session.subagents],
    ["Problem", session.problem && (session.problem.text ?? session.problem.kind)],
    ["Waiting on", session.needs],
    ["Next step", session.nextStep],
    ["Recap", session.recap],
    ["Last reply", session.lastReply ?? session.detail],
    ["Your last message", session.lastPrompt],
    ["Open", session.attach],
  ];
  const lines = facts.flatMap(([name, value]) =>
    value === undefined || value === "" ? [] : [`${name}: ${plain(String(value))}`],
  );
  return [...lines, ...session.prs.map((pr) => `Pull request: ${plain(pr.url)}`)];
}
