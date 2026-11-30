/** The folders under ~/.claude worth watching. */
export const WATCHED_FOLDERS = ["sessions", "jobs", "projects"];

/**
 * What a changed file under ~/.claude affects: "list" means the session list or a status may differ, "detail" means
 * only a transcript grew. `relative` is the path below ~/.claude. Other files return undefined.
 */
export function changeKind(relative: string): "list" | "detail" | undefined {
  const path = relative.replaceAll("\\", "/").replace(/^\//, "");
  if (/^sessions\/\d+\.json$/.test(path) || /^jobs\/[^/]+\/state\.json$/.test(path)) return "list";
  if (/^projects\/[^/]+\/[^/]+\.jsonl$/.test(path)) return "detail";
}
