// Sessions wtop itself just sent to. Claude Code lists a woken session as running only after a few seconds, so a second
// send in that gap starts a copy (seen in #25). Each send claims its session here first. The claims are files on disk,
// so they hold across `wtop send` processes and the web view. A file is empty: its name is the session id, and its time
// is when it was claimed. The message is never written.
import { mkdir, open, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";

/** Claude Code keeps a finished background session listed as active for 3 to 5 minutes, so waiting costs little. */
export const COOLDOWN_MS = 5 * 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `WTOP_STATE_DIR`, else `~/.local/state/wtop`. Claims go in its `sent` folder. */
export const stateDir = (env: NodeJS.ProcessEnv = process.env, home = homedir()) =>
  env.WTOP_STATE_DIR || `${home}/.local/state/wtop`;

export interface Ledger {
  /** Milliseconds until wtop may send to the session again; 0 when it may now. */
  wait: (id: string) => Promise<number>;
  /** Claims the session for the cooldown, or throws when it is claimed. Of two claims at once, one fails. */
  claim: (id: string) => Promise<void>;
}

/** Why wtop refuses to send again yet. */
export function recentlySent(id: string, waitMs: number): Error {
  const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
  return new Error(
    `wtop sent to session ${id.slice(0, 8)} moments ago, and Claude Code may not list it as running yet. ` +
      `Try again in ${minutes} min, so a second send cannot start a copy.`,
  );
}

export function createLedger(dir = `${stateDir()}/sent`, cooldown = COOLDOWN_MS, now = Date.now): Ledger {
  const file = (id: string) => {
    if (!UUID.test(id)) throw new Error(`"${id.slice(0, 8)}" is not a full session id`);
    return `${dir}/${id.toLowerCase()}`;
  };
  async function wait(id: string): Promise<number> {
    const info = await stat(file(id)).catch(() => undefined);
    // Capped, so a clock that jumped back cannot hold a session for longer than the cooldown.
    return info ? Math.min(cooldown, Math.max(0, info.mtimeMs + cooldown - now())) : 0;
  }
  async function claim(id: string): Promise<void> {
    await mkdir(dir, { recursive: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // "wx" creates the file only if it does not exist, in one step, so two senders cannot both get it.
        await (await open(file(id), "wx")).close();
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const left = await wait(id);
        if (left > 0) throw recentlySent(id, left);
        await unlink(file(id)).catch(() => {}); // an old claim; the next attempt replaces it
      }
    }
    throw recentlySent(id, cooldown);
  }
  return { wait, claim };
}
