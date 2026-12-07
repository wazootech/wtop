// What a row says, in the same words and order as the web view's rows (src/web/index.html).
import type { Session } from "@/core/session.ts";
import { age } from "@/output/text.ts";
import { type Line, safe, type Tone } from "./lines.ts";

/** A labeled piece of an opened row. */
export interface Block {
  label: string;
  text: string;
  tone?: Tone;
}

const HEADLINES = [
  ["needs", "Waiting on"],
  ["next", "Next step"],
  ["step", "Latest step"],
  ["reply", "Last reply"],
] as const;

export function problemText({ status, problem }: Session): string | undefined {
  if (!problem || status === "working") return undefined;
  const text =
    problem.kind === "interrupted" ? "Interrupted before it finished" : problem.text || "Ended with an error";
  return text.slice(0, 200);
}

function texts(session: Session) {
  return {
    needs: session.needs,
    next: session.nextStep,
    step: session.status === "working" ? session.currentStep : undefined,
    reply: session.lastReply || session.detail,
  };
}

/** The one line a closed row shows. A problem leads it, so cutting the line can never hide it. */
export function headline(session: Session): Line {
  const text = texts(session);
  const problem = problemText(session);
  const found = HEADLINES.find(([key]) => text[key]);
  const line: Line = [];
  if (problem)
    line.push({ text: `✕ ${session.problem?.kind === "interrupted" ? "Interrupted" : "Error"} `, tone: "error" });
  if (found) {
    const [key, label] = found;
    line.push({ text: `${label}: `, tone: "muted" }, safe(text[key] ?? "", key === "needs" ? "strong" : undefined));
  } else if (problem && session.problem?.kind === "error") line.push(safe(problem));
  return line;
}

/** The session's text in full, most actionable first. The same text is never shown twice. */
export function blocks(session: Session): Block[] {
  const text = texts(session);
  const showReply = !text.next && (!session.recap || !(text.needs || text.step));
  const fields: [string, string | false | undefined, Tone?][] = [
    ["Problem", problemText(session), "error"],
    ["Waiting on", text.needs, "strong"],
    ["Next step", text.next, text.needs ? undefined : "strong"],
    ["Latest step", text.step],
    ["Recap", session.recap],
    ["Last reply", showReply && text.reply],
    ["Your last message", session.lastPrompt],
  ];
  const shown = new Set<string>();
  return fields.flatMap(([label, value, tone]) => {
    if (!value || shown.has(value)) return [];
    shown.add(value);
    return [{ label, text: value, tone }];
  });
}

/** Only what the age needs, so a closed session, which has no status, can use it too. */
export interface Timing {
  status?: string;
  waitingSince?: number;
  lastActivity?: number;
}

export function rowAge({ status, waitingSince, lastActivity }: Timing, now: number): string {
  if (status === "needs" && waitingSince) return `waiting ${age(waitingSince, now)}`;
  return lastActivity ? `${age(lastActivity, now)} ago` : "no activity";
}

const dotted = (parts: (string | number | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The facts a closed row leaves out, without repeating what the row already says. */
export function facts(session: Session, group: string, now: number): string {
  const { name, title, kind, state, model, contextTokens: tokens, compacted, subagents } = session;
  const waiting = session.status === "needs" && session.waitingSince ? age(session.waitingSince, now) : "";
  const active = session.lastActivity ? age(session.lastActivity, now) : "";
  const size = tokens && (tokens < 1000 ? tokens : `${Math.round(tokens / 1000)}k`);
  return dotted([
    session.key.slice(0, 8),
    title && name !== title && name,
    kind === "background" ? "background" : "terminal",
    state.toLowerCase() !== group.toLowerCase() && state,
    waiting && active && active !== waiting && `active ${active} ago`,
    model?.replace(/^claude-/, ""),
    size && `${size} context${compacted ? " after compaction" : ""}`,
    subagents && `${subagents} subagent${subagents === 1 ? "" : "s"}`,
  ]);
}
