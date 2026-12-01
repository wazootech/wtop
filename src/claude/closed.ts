// Finds transcripts of closed interactive sessions under ~/.claude/projects. It reads only the first and last few
// kilobytes of each transcript, and only again when the file changes.
import { readdir, stat } from "node:fs/promises";
import { report } from "@/core/diagnostics.ts";
import type { Details } from "@/core/session.ts";
import { isMissing, readHead, readTail } from "./files.ts";
import { SESSION_ID_SOURCE } from "./ids.ts";
import { list, obj, type Obj, parseLine, str } from "./json.ts";
import { parseTranscript } from "./transcript.ts";

// Measured on real transcripts: the first `cwd` and `entrypoint` sit in the first 30 KB, the last title in the last 34 KB.
const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 64 * 1024;
const SESSION_FILE = new RegExp(`^(${SESSION_ID_SOURCE})\\.jsonl$`, "i");

interface TranscriptFile {
  id: string;
  path: string;
  size: number;
  modified: number;
}

export interface ClosedTranscript {
  id: string;
  cwd: string;
  details: Details;
}

const isFork = (record: Obj, id: string) =>
  record.type === "derived-from" && list(record.sessions).some((s) => obj(s).via === "fork" && obj(s).id !== id);

/**
 * The working directory of a session someone started in a terminal. Undefined for scripted sessions (`claude -p` is
 * `sdk-cli`, the Agent SDK is `sdk-ts`), background sessions, subagents, and forks of another session.
 */
export function interactiveCwd(lines: string[], id: string): string | undefined {
  let entrypoint: string | undefined;
  let cwd: string | undefined;
  for (const line of lines) {
    const record = parseLine(line);
    if (!record) continue;
    if (record.isSidechain === true || record.sessionKind === "bg" || isFork(record, id)) return undefined;
    entrypoint ??= str(record.entrypoint);
    cwd ??= str(record.cwd);
  }
  return entrypoint === "cli" && cwd ? cwd : undefined;
}

/** Transcripts changed since `since`. Subagent transcripts live in subfolders, so they are never listed. */
async function listTranscripts(claudeDir: string, since: number): Promise<TranscriptFile[]> {
  const root = `${claudeDir}/projects`;
  const projects = await readdir(root, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    projects
      .filter((project) => project.isDirectory())
      .map(async (project) => {
        const names = await readdir(`${root}/${project.name}`).catch(() => []);
        return await Promise.all(
          names.map(async (name) => {
            const id = SESSION_FILE.exec(name)?.[1];
            const path = `${root}/${project.name}/${name}`;
            const info = id ? await stat(path).catch(() => undefined) : undefined;
            if (!id || !info?.isFile() || info.mtimeMs < since) return [];
            return [{ id: id.toLowerCase(), path, size: info.size, modified: info.mtimeMs }];
          }),
        );
      }),
  );
  return found.flat(2);
}

export function createClosedTranscripts(claudeDir: string) {
  let cache = new Map<string, { stamp: string; value?: ClosedTranscript }>();

  async function read(file: TranscriptFile): Promise<ClosedTranscript | undefined> {
    const cwd = interactiveCwd(await readHead(file.path, file.size, HEAD_BYTES), file.id);
    if (!cwd) return undefined;
    const details = parseTranscript(await readTail(file.path, file.size, TAIL_BYTES));
    return { id: file.id, cwd, details: { ...details, lastActivity: details.lastActivity ?? file.modified } };
  }

  /** Transcripts of interactive sessions changed since `since`. Forgets files that are gone. */
  return async (since: number): Promise<ClosedTranscript[]> => {
    const next = new Map<string, { stamp: string; value?: ClosedTranscript }>();
    for (const file of await listTranscripts(claudeDir, since)) {
      const stamp = `${file.size}:${file.modified}`;
      const cached = cache.get(file.path);
      try {
        next.set(file.path, cached?.stamp === stamp ? cached : { stamp, value: await read(file) });
      } catch (error) {
        // A transcript deleted between listing and reading it is expected, not a failure.
        if (!isMissing(error)) report(`wtop: cannot read ${file.path}: ${error}`);
      }
    }
    cache = next;
    return [...next.values()].flatMap((entry) => (entry.value ? [entry.value] : []));
  };
}
