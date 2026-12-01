// The session list, from the supported `claude agents --json` command.
import type { Reported } from "@/core/session.ts";
import { list, num, obj, str } from "./json.ts";

export interface AgentEntry extends Reported {
  sessionId: string;
  cwd: string;
  startedAt: number;
  id?: string;
  pid?: number;
  name?: string;
  waitingFor?: string;
}

export function parseAgents(value: unknown): AgentEntry[] {
  return list(value).flatMap((item) => {
    const entry = obj(item);
    const sessionId = str(entry.sessionId) ?? str(entry.id);
    if (!sessionId) return [];
    return [
      {
        sessionId,
        cwd: str(entry.cwd) ?? "",
        kind: str(entry.kind) ?? "unknown",
        startedAt: num(entry.startedAt) ?? 0,
        id: str(entry.id),
        pid: num(entry.pid),
        name: str(entry.name),
        state: str(entry.state),
        status: str(entry.status),
        waitingFor: str(entry.waitingFor),
      },
    ];
  });
}

/** Every listed session, or with `all` false only the active ones (finished background sessions left out). */
export async function listAgents(all = true): Promise<AgentEntry[]> {
  if (!Bun.which("claude")) throw new Error("`claude` is not on your PATH. Install Claude Code first.");
  const child = Bun.spawn(["claude", "agents", "--json", ...(all ? ["--all"] : [])], {
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`claude agents failed: ${stderr.slice(0, 500)}`);
  return parseAgents(JSON.parse(stdout));
}
