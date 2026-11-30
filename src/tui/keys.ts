// Turns raw terminal input into key names.

const ESC = "\u001b";
const SEQUENCES: Record<string, string> = { A: "up", B: "down", "5~": "pageup", "6~": "pagedown" };
const CONTROLS: Record<string, string> = { "\u0003": "ctrl-c", "\u001a": "ctrl-z", "\r": "enter", "\n": "enter" };

interface Read {
  key?: string;
  length: number;
}

/** Reads the sequence starting at an escape. Returns undefined when the rest of it has not arrived yet. */
function readEscape(text: string): Read | undefined {
  const second = text[1];
  // An escape on its own is the Escape key. Both `ESC [` and `ESC O` introduce arrow keys.
  if (second !== "[" && second !== "O") return { key: "escape", length: 1 };
  for (let end = 2; end < text.length; end++) {
    if (/[A-Za-z~]/.test(text.charAt(end))) return { key: SEQUENCES[text.slice(2, end + 1)], length: end + 1 };
  }
  return undefined;
}

/** `held` is an unfinished sequence from the previous read. Unknown sequences are skipped. */
export function decodeKeys(input: string, held = ""): { keys: string[]; held: string } {
  let rest = held + input;
  const keys: string[] = [];
  while (rest) {
    const first = rest.charAt(0);
    const read = first === ESC ? readEscape(rest) : { key: CONTROLS[first] ?? first, length: 1 };
    if (!read) return { keys, held: rest };
    if (read.key) keys.push(read.key);
    rest = rest.slice(read.length);
  }
  return { keys, held: "" };
}
