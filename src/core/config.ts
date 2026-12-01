// The config file that declares custom panels. It is only read from a place the person chose, never from the
// current directory, so a cloned repository cannot change what is shown.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { type PanelSpec, REST } from "./layout.ts";

export interface Location {
  path: string;
  /** True when the person named the file, so its absence is a mistake. */
  explicit: boolean;
}

/**
 * `--config` wins, then `WTOP_CONFIG`, then `~/.config/wtop/config.toml`. The folder from before the rename,
 * `~/.config/wazootop`, is read only when the new file does not exist.
 */
export function configLocation(
  flag?: string,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
  exists: (path: string) => boolean = existsSync,
): Location {
  const named = flag ?? (env.WTOP_CONFIG || undefined);
  if (named !== undefined) return { path: named, explicit: true };
  const path = `${home}/.config/wtop/config.toml`;
  const legacy = `${home}/.config/wazootop/config.toml`;
  return { path: !exists(path) && exists(legacy) ? legacy : path, explicit: false };
}

const KEYS: Record<keyof PanelSpec, "string" | "boolean"> = {
  name: "string",
  where: "string",
  sort: "string",
  reverse: "boolean",
  collapsed: "boolean",
};

const isTable = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parsePanel(value: unknown, number: number): PanelSpec {
  if (!isTable(value)) throw new Error(`panel ${number} is not a table`);
  for (const [key, field] of Object.entries(value)) {
    const wanted = Object.hasOwn(KEYS, key) ? KEYS[key as keyof PanelSpec] : undefined;
    if (!wanted) throw new Error(`panel ${number} has an unknown setting "${key}"`);
    if (typeof field !== wanted) throw new Error(`panel ${number}: "${key}" must be a ${wanted}`);
  }
  const panel = value as unknown as PanelSpec;
  if (!panel.name?.trim()) throw new Error(`panel ${number} needs a name`);
  if (!panel.where?.trim()) throw new Error(`panel "${panel.name}" needs a "where" query`);
  return panel;
}

export function parseConfig(text: string): PanelSpec[] {
  const document: unknown = Bun.TOML.parse(text);
  const root = isTable(document) ? document : {};
  const unknown = Object.keys(root).find((key) => key !== "panel");
  if (unknown) throw new Error(`unknown setting "${unknown}"`);
  if (!Array.isArray(root.panel) || !root.panel.length) throw new Error("it has no [[panel]] entries");
  const panels = root.panel.map((panel, index) => parsePanel(panel, index + 1));
  const seen = new Set([REST.toLowerCase()]);
  for (const { name } of panels) {
    if (seen.has(name.toLowerCase())) throw new Error(`the panel name "${name}" is already used`);
    seen.add(name.toLowerCase());
  }
  return panels;
}

/** Printed by `wtop config`. It reproduces the default panels, ready to edit. */
export const DEFAULT_CONFIG = `# wtop panels. Save as ~/.config/wtop/config.toml and edit.
# Each query is jq, run on the records that \`wtop ls --json\` prints. The first panel that matches a session keeps it,
# and anything left over appears under "Everything else". Settings: name, where, sort, reverse, collapsed.

[[panel]]
name = "Needs you"
where = '.status == "needs"'
sort = '.waitingSince // "9999"'

[[panel]]
name = "Working"
where = '.status == "working"'
sort = '.lastActivity'
reverse = true

[[panel]]
name = "Recent"
where = '.status == "recent"'
sort = '.lastActivity'
reverse = true

[[panel]]
name = "Parked"
where = '.status == "parked"'
sort = '.lastActivity'
reverse = true
collapsed = true

[[panel]]
name = "Done"
where = '.status == "done"'
sort = '.lastActivity'
reverse = true
collapsed = true
`;
