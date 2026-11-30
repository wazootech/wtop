// Runs the panel queries with the installed `jq`, which is needed only for custom panels.
import type { PanelSpec } from "./layout.ts";

const TIMEOUT_MS = 5000;

export const findJq = () => Bun.which("jq");

/** One program for every panel, so each update runs `jq` once. Queries sit on their own lines: a comment ends there. */
export function jqProgram(specs: PanelSpec[]): string {
  const panels = specs.map(({ where, sort, reverse }) => {
    const sorted = sort ? `| sort_by(\n${sort}\n)` : "";
    return `(map(select(\n${where}\n)) ${sorted} ${reverse ? "| reverse" : ""} | map(.id))`;
  });
  return `[\n${panels.join(",\n")}\n]`;
}

async function run(jq: string, program: string, input: string): Promise<unknown> {
  const child = Bun.spawn([jq, "-c", program], {
    stdin: new Blob([input]),
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
  });
  const finished = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  const expired = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    stop(child);
    expired.reject(new Error(`jq took longer than ${TIMEOUT_MS / 1000}s`));
  }, TIMEOUT_MS);
  const [stdout, stderr, code] = await Promise.race([finished, expired.promise]).finally(() => clearTimeout(timer));
  if (code !== 0) throw new Error(stderr.trim().split("\n").slice(0, 3).join(" ").slice(0, 300));
  return JSON.parse(stdout);
}

/**
 * On Windows `jq` can be a launcher that starts the real program, as some package managers install it. Stopping only
 * the launcher would leave the query running and its output open, so the whole process tree is stopped.
 */
function stop(child: { pid: number; kill: () => void }): void {
  if (process.platform === "win32") {
    const tree = ["taskkill", "/T", "/F", "/PID", String(child.pid)];
    Bun.spawnSync(tree, { stdout: "ignore", stderr: "ignore", windowsHide: true });
  }
  child.kill();
}

const isKeys = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** Names the first panel whose query fails on its own, to say which one to fix. */
async function blame(jq: string, specs: PanelSpec[], input: string, error: unknown): Promise<Error> {
  const [only, ...others] = specs;
  // With one panel there is nothing to search, and a slow query need not run twice.
  if (only && !others.length)
    return new Error(`panel "${only.name}": ${error instanceof Error ? error.message : error}`);
  for (const spec of specs) {
    const own = await run(jq, jqProgram([spec]), input).then(
      () => undefined,
      (failure: Error) => failure,
    );
    if (own) return new Error(`panel "${spec.name}": ${own.message}`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

/** For each panel, the ids of the records it matches, in its order. */
export async function matchPanels(specs: PanelSpec[], records: object[], jq = findJq()): Promise<string[][]> {
  if (!jq) throw new Error("custom panels need `jq`, which is not on your PATH. Install it: https://jqlang.org");
  const input = JSON.stringify(records);
  let output: unknown;
  try {
    output = await run(jq, jqProgram(specs), input);
  } catch (error) {
    throw await blame(jq, specs, input, error);
  }
  if (Array.isArray(output) && output.length === specs.length && output.every(isKeys)) return output;
  throw new Error("a panel query changed the shape of the result. Each `where` must be a single filter.");
}
