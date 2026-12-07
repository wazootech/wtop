// The keys of the search field and the folder list. While either is open, it takes the keys first.
import { folders } from "./filters.ts";
import { type State, stops } from "./state.ts";

const MAX_QUERY = 200;
const MOVES = new Set(["up", "down", "pageup", "pagedown"]);
const segmenter = new Intl.Segmenter();

/** A key that types one character. Named keys such as `up` are longer than one character. */
const typed = (key: string) => [...segmenter.segment(key)].length === 1 && !/\p{Cc}/u.test(key);

/** The text without its last character, keeping characters whole. */
const dropLast = (text: string) =>
  Array.from(segmenter.segment(text), (part) => part.segment)
    .slice(0, -1)
    .join("");

/** After the filter changes, keeps the cursor where it was if that is still shown, else on the first row shown. */
function refocus(state: State): State {
  const all = stops(state);
  if (state.cursor && all.includes(state.cursor)) return state;
  return { ...state, cursor: all.find((stop) => stop.startsWith("s:")) ?? all[0] };
}

/** The folder list's entries: "" stands for "All folders". */
export const folderChoices = (state: State) => ["", ...folders(state.sessions, state.closed)];

function pick(state: State, key: string): State {
  const choices = folderChoices(state);
  const at = state.picking ?? 0;
  if (key === "escape") return { ...state, picking: undefined };
  if (key === "enter") {
    const folder = choices[at] || undefined;
    return refocus({ ...state, picking: undefined, filters: { ...state.filters, folder }, top: 0 });
  }
  const step = key === "up" || key === "k" ? -1 : key === "down" || key === "j" ? 1 : 0;
  return { ...state, picking: Math.max(0, Math.min(at + step, choices.length - 1)) };
}

function edit(state: State, key: string): State | undefined {
  const query = state.filters.query;
  if (key === "enter") return { ...state, searching: false };
  if (MOVES.has(key)) return undefined; // the arrows still move the cursor while typing
  let next = query;
  if (key === "escape") next = "";
  else if (key === "backspace") next = dropLast(query);
  else if (typed(key)) next = (query + key).slice(0, MAX_QUERY);
  const searching = key !== "escape";
  return refocus({ ...state, searching, filters: { ...state.filters, query: next }, top: 0 });
}

/** Handles the key when the search field or the folder list is open. Undefined leaves it to the board. */
export function searchKey(state: State, key: string): State | undefined {
  if (state.picking !== undefined) return pick(state, key);
  if (state.searching) return edit(state, key);
  if (key === "/") return { ...state, searching: true, help: false };
  if (key === "f") {
    const at = Math.max(0, folderChoices(state).indexOf(state.filters.folder ?? ""));
    return { ...state, picking: at, help: false };
  }
  if (key === "v") return { ...state, density: state.density === "compact" ? "comfortable" : "compact" };
  return undefined;
}
