// The public JSON format, described in docs/json.md. Add fields freely; renaming or removing one needs a new version.
import type { Change } from "@/core/changes.ts";
import type { Details, Session } from "@/core/session.ts";

export const SCHEMA_VERSION = 1;

export const iso = (value: number | undefined) => (value ? new Date(value).toISOString() : undefined);

/** Conversation text. It is only included when asked for, so piping output cannot leak it by accident. */
export function messages(session: Details & { needs?: string; detail?: string }) {
  const { needs, nextStep, recap, lastPrompt, lastReply, currentStep, detail } = session;
  return { needs, nextStep, recap, lastPrompt, lastReply, currentStep, detail, problem: session.problem?.text };
}

export function toRecord(session: Session, full: boolean) {
  return {
    v: SCHEMA_VERSION,
    id: session.key,
    name: session.name,
    title: session.title,
    status: session.status,
    state: session.state,
    kind: session.kind,
    folder: session.folder,
    cwd: session.cwd,
    startedAt: iso(session.startedAt),
    lastActivity: iso(session.lastActivity),
    waitingSince: iso(session.waitingSince),
    model: session.model,
    contextTokens: session.contextTokens,
    compacted: session.compacted,
    subagents: session.subagents,
    problem: session.problem?.kind,
    pullRequests: session.prs.map((pr) => pr.url),
    attach: session.attach,
    messages: full ? messages(session) : undefined,
  };
}

export function toEvent(change: Change, full: boolean) {
  return {
    v: SCHEMA_VERSION,
    event: change.event,
    previousStatus: change.previousStatus,
    session: toRecord(change.session, full),
  };
}
