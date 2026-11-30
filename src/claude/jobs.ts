// Background job files under ~/.claude/jobs.
import { type Obj, parseLine, readJson, time } from "./json.ts";

export interface Job {
  state: Obj;
  lastAt?: number;
  waitingSince?: number;
}

/** Reads a job's timeline: when it last changed, and since when it has been waiting. */
export function parseTimeline(lines: string[]): { lastAt?: number; waitingSince?: number } {
  const events = lines.flatMap((line) => {
    const event = parseLine(line);
    const at = time(event?.at);
    return event && at ? [{ at, state: event.state }] : [];
  });
  let waitingSince: number | undefined;
  for (const event of events.toReversed()) {
    if (event.state !== "blocked" && event.state !== "failed") break;
    waitingSince = event.at;
  }
  return { lastAt: events.at(-1)?.at, waitingSince };
}

export async function readJob(claudeDir: string, id: string | undefined): Promise<Job | undefined> {
  if (!id || !/^[0-9a-f]+$/i.test(id)) return undefined;
  const folder = `${claudeDir}/jobs/${id}`;
  const timeline = Bun.file(`${folder}/timeline.jsonl`);
  const lines = (await timeline.exists()) ? (await timeline.text()).split("\n") : [];
  return { state: (await readJson(`${folder}/state.json`)) ?? {}, ...parseTimeline(lines) };
}
