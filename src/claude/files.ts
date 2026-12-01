// Finds and reads transcripts under ~/.claude/projects.
import { readdir, stat } from "node:fs/promises";
import { report } from "@/core/diagnostics.ts";
import type { Details } from "@/core/session.ts";
import { parseTranscript } from "./transcript.ts";

const TAIL_BYTES = 2 * 1024 * 1024;

export async function readTail(path: string, size: number, bytes = TAIL_BYTES): Promise<string[]> {
  const start = Math.max(0, size - bytes);
  const lines = (await Bun.file(path).slice(start, size).text()).split("\n");
  if (start > 0) lines.shift(); // the first line is cut off
  return lines;
}

export async function readHead(path: string, size: number, bytes: number): Promise<string[]> {
  const lines = (await Bun.file(path).slice(0, Math.min(size, bytes)).text()).split("\n");
  if (size > bytes) lines.pop(); // the last line is cut off
  return lines;
}

export const isMissing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

export async function countSubagents(transcriptPath: string): Promise<number> {
  try {
    const names = await readdir(`${transcriptPath.replace(/\.jsonl$/, "")}/subagents`, { recursive: true });
    return names.filter((name) => /(^|[\\/])agent-[^\\/]+\.jsonl$/.test(name)).length;
  } catch {
    return 0; // most sessions have no subagent folder
  }
}

export function createTranscripts(claudeDir: string) {
  const paths = new Map<string, string>();
  const cache = new Map<string, { stamp: string; details: Details }>();

  async function find(sessionId: string): Promise<string | undefined> {
    const known = paths.get(sessionId);
    if (known && (await Bun.file(known).exists())) return known;
    // Claude Code deletes old transcripts, so drop what was remembered about one that is gone.
    if (known) {
      paths.delete(sessionId);
      cache.delete(known);
    }
    if (!/^[0-9a-f-]+$/i.test(sessionId)) return undefined;
    const projects = await readdir(`${claudeDir}/projects`, { withFileTypes: true }).catch(() => []);
    for (const project of projects) {
      if (!project.isDirectory()) continue;
      const path = `${claudeDir}/projects/${project.name}/${sessionId}.jsonl`;
      if (await Bun.file(path).exists()) {
        paths.set(sessionId, path);
        return path;
      }
    }
  }

  async function read(path: string | undefined): Promise<Details> {
    if (!path) return { prs: [] };
    try {
      const info = await stat(path);
      const stamp = `${info.size}:${info.mtimeMs}`;
      const cached = cache.get(path);
      if (cached?.stamp === stamp) return cached.details;
      const details = parseTranscript(await readTail(path, info.size));
      cache.set(path, { stamp, details });
      return details;
    } catch (error) {
      // A transcript deleted between finding and reading it is expected, not a failure.
      if (!isMissing(error)) report(`wtop: cannot read ${path}: ${error}`);
      return { prs: [] };
    }
  }

  return { find, read };
}
