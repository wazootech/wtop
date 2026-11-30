// Narrowing helpers for Claude Code's files, whose formats are undocumented and so are never trusted.

export type Obj = Record<string, unknown>;

const TEXT_LIMIT = 1500;

export const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const obj = (value: unknown): Obj => (isObj(value) ? value : {});
export const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
export const num = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** A timestamp string in milliseconds, or undefined when it is missing or unreadable. */
export const time = (value: unknown): number | undefined => Date.parse(str(value) ?? "") || undefined;

export function parseLine(line: string): Obj | undefined {
  try {
    const value: unknown = JSON.parse(line);
    return isObj(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export async function readJson(path: string): Promise<Obj | undefined> {
  try {
    const value: unknown = await Bun.file(path).json();
    return isObj(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function clip(value: unknown): string | undefined {
  const trimmed = str(value)?.trim();
  if (!trimmed) return undefined;
  return trimmed.length > TEXT_LIMIT ? `${trimmed.slice(0, TEXT_LIMIT)}…` : trimmed;
}
