// How the live view tells the person: the terminal bell, plus a desktop notification where the terminal shows one.
import { plain } from "@/output/text.ts";
import { cut } from "@/output/width.ts";
import type { Announcement } from "./announce.ts";

const BELL = "\u0007";
const LIMIT = 200;

/** Terminals known to show a plain OSC 9 as a desktop notification, by `TERM_PROGRAM`. */
const OSC9_PROGRAMS = new Set(["iTerm.app", "WezTerm", "ghostty"]);

/**
 * Whether a plain OSC 9 becomes a desktop notification. Only terminals known to show one: elsewhere it can do
 * something else (Windows Terminal and ConEmu read `OSC 9;4` as progress). tmux and screen pass it on only when set up
 * to, which a program cannot tell, so inside them only the bell goes out.
 */
export function showsOsc9(env: Record<string, string | undefined>): boolean {
  if (env.TMUX || env.STY) return false;
  if (env.KITTY_WINDOW_ID || env.TERM === "xterm-kitty") return true;
  return OSC9_PROGRAMS.has(env.TERM_PROGRAM ?? "");
}

/**
 * The bytes for one announcement. The text starts with "wtop:" so it can never begin with digits and a semicolon,
 * which some terminals read as an OSC 9 command, and carries no control characters.
 */
export function notification(announcement: Announcement, osc9: boolean): string {
  if (!osc9) return BELL;
  const parts = [`Needs you: ${announcement.title}`, announcement.folder, announcement.ask || "waiting for your input"];
  const text = cut(plain(`wtop: ${parts.map(plain).join(" · ")}`).replaceAll(";", ","), LIMIT);
  return `${BELL}\u001b]9;${text}\u0007`;
}
