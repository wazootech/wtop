// The command `wtop send` runs, as process arguments, and as text to show a person before it runs.
import { quotePosix, quotePowerShell } from "@/core/shell.ts";
import type { Target } from "./target.ts";

export const SHELLS = ["posix", "powershell"] as const;
export type Shell = (typeof SHELLS)[number];

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Control characters could rewrite the terminal while the command is shown; direction marks could reorder it.
export const UNSHOWABLE = /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u;

export interface SendPlan {
  id: string;
  cwd: string;
  /** Every argument after `claude`, ending with the message. Never joined into a string to run. */
  args: string[];
}

/**
 * Checks what can be checked without the disk. The message follows `--`, so text that starts with `-` stays a prompt
 * and is never read as an option.
 */
export function planSend(target: Target, message: string): SendPlan {
  if (!UUID.test(target.id)) throw new Error(`"${target.key.slice(0, 8)}" has no full session id to resume`);
  if (!target.cwd || UNSHOWABLE.test(target.cwd)) throw new Error("the session's folder cannot be shown safely");
  if (!message.trim()) throw new Error("the message is empty");
  if (UNSHOWABLE.test(message.replace(/[\n\t]/g, ""))) {
    throw new Error("the message holds control characters or direction marks, so it cannot be shown before sending");
  }
  return { id: target.id, cwd: target.cwd, args: ["--resume", target.id, "--bg", "--", message] };
}

/** The arguments without the message, for JSON output unless `--full` is passed. */
export const withoutMessage = (plan: SendPlan) => ["claude", ...plan.args.slice(0, -1)];

/** The platform's usual shell. Git Bash and other POSIX shells on Windows set `SHELL` or `MSYSTEM`. */
export function defaultShell(env: NodeJS.ProcessEnv = process.env, platform = process.platform): Shell {
  return platform === "win32" && !env.SHELL && !env.MSYSTEM ? "powershell" : "posix";
}

/** One line to paste into `shell` that changes to the session's folder and runs the same command. */
export function display(plan: SendPlan, shell: Shell): string {
  const quote = shell === "posix" ? quotePosix : quotePowerShell;
  const run = ["claude", ...plan.args.slice(0, -1), quote(plan.args.at(-1) ?? "")].join(" ");
  return shell === "posix"
    ? `cd -- ${quote(plan.cwd)} && ${run}`
    : `Set-Location -LiteralPath ${quote(plan.cwd)}; ${run}`;
}
