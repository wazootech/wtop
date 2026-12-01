// Shell commands shown for a person to copy. wtop never runs them, so nothing here builds a string for execution.

export interface ShellCommands {
  posix: string;
  powershell: string;
}

// Control characters could end the command early when pasted; direction marks could show it in a different order.
const UNSAFE = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;

/** One POSIX shell word. Nothing is special inside single quotes, so only a single quote needs escaping. */
export const quotePosix = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** One PowerShell literal string. PowerShell also ends a single-quoted string at the typographic single quotes. */
export const quotePowerShell = (text: string) => `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;

/**
 * `command` run from `cwd`, written for each shell. `cwd` comes from an untrusted transcript, so a folder that cannot be
 * shown safely gets no commands. `command` must already be safe to show, such as one built from a checked session id.
 */
export function runIn(cwd: string, command: string): ShellCommands | undefined {
  if (!cwd || UNSAFE.test(cwd)) return undefined;
  return {
    posix: `cd -- ${quotePosix(cwd)} && ${command}`,
    powershell: `Set-Location -LiteralPath ${quotePowerShell(cwd)}; ${command}`,
  };
}
