// How each key changes what the live view shows. No input or output happens here.
import { groups } from "./groups.ts";
import { searchKey } from "./search.ts";
import { sendKey } from "./send.ts";
import { cursorIndex, recursor, type State, selectedKey, stops } from "./state.ts";

export type Action = "quit" | "refresh" | "open" | "send" | "confirm" | "cancel";

const STEPS: Record<string, -1 | 1> = { up: -1, k: -1, down: 1, j: 1 };
const PAGES: Record<string, -1 | 1> = { pageup: -1, pagedown: 1 };

function move(state: State, by: number): State {
  const all = stops(state);
  return { ...state, cursor: all[Math.max(0, Math.min(cursorIndex(state) + by, all.length - 1))] };
}

/** Opens, closes, or flips the group or row under the cursor. */
function toggle(state: State, want?: boolean): State {
  const at = stops(state)[cursorIndex(state)] ?? "";
  const key = selectedKey(state);
  if (key) {
    const open = want ?? !state.open.includes(key);
    return { ...state, open: open ? [...new Set([...state.open, key])] : state.open.filter((k) => k !== key) };
  }
  const group = groups(state).find((g) => `g:${g.id}` === at);
  if (!group || state.filter) return state;
  return { ...state, groups: { ...state.groups, [group.id]: want ?? !group.open } };
}

/** Left on an open row closes it; on a closed row, or a heading, it closes the group and moves to its heading. */
function close(state: State): State {
  const key = selectedKey(state);
  if (!key || state.open.includes(key)) return toggle(state, false);
  const group = groups(state).find((g) => [...g.sessions, ...g.closed].some((s) => s.key === key));
  if (!group || state.filter) return state;
  return { ...state, cursor: `g:${group.id}`, groups: { ...state.groups, [group.id]: false } };
}

/** `0` shows every panel; another digit shows the panel in that position. */
function filterTo(state: State, digit: number): State {
  if (digit > (state.layout?.panels.length ?? 0)) return state;
  // `0` shows everything: every panel, and no search or folder filter.
  const filters = digit ? state.filters : { query: "" };
  const next: State = { ...state, filter: digit || undefined, filters, top: 0 };
  return recursor(state, next);
}

function navigate(state: State, key: string, page: number): State {
  if (key === "?") return { ...state, help: !state.help };
  if (state.help) return key === "escape" ? { ...state, help: false } : state;
  if (key === "enter" || key === " ") return toggle(state);
  if (key === "right" || key === "l") return toggle(state, true);
  if (key === "left" || key === "h" || key === "escape") return close(state);
  if (/^[0-9]$/.test(key)) return filterTo(state, Number(key));
  const step = STEPS[key] ?? (PAGES[key] ?? 0) * page;
  return step ? move(state, step) : state;
}

/** `page` is how many lines the board shows at once. `pasted` is the text of a `paste` key. */
export function press(state: State, key: string, page: number, pasted?: string): { state: State; action?: Action } {
  if (state.confirm) return { state: { ...state, confirm: undefined }, action: key === "y" ? "confirm" : "cancel" };
  // The message field takes every key while open, then the search field and folder list, then `s`.
  if (state.writing !== undefined) return sendKey(state, key, pasted)!;
  const searched = searchKey(state, key, pasted);
  if (searched) return { state: searched };
  const written = sendKey(state, key);
  if (written) return written;
  if (key === "q") return { state, action: "quit" };
  if (key === "r") return { state, action: "refresh" };
  if (key === "o" && !state.help) return { state, action: "open" };
  return { state: navigate(state, key, page) };
}
