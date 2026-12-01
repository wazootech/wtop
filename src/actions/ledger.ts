// Sessions wtop itself just sent to or opened. Claude Code lists a woken session as running only after a few seconds,
// so a second send in that gap starts a copy (seen in #25). Each send, and each open of a closed session, claims its
// session here first. The claims are files on disk, so they hold across wtop processes and the web view. A file is
// empty: its name is the session id, and its time is when it was claimed. The message is never written.
import { mkdir, open, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { SESSION_ID } from "@/claude/ids.ts";

/** How long a claim holds. It only has to outlast the seconds before Claude Code lists the session as running. */
export const COOLDOWN_MS = 5 * 60_000;
// A takeover holds its lock for a few milliseconds. A lock older than this was left by a process that died holding it.
const LOCK_STALE_MS = 10_000;

/** `WTOP_STATE_DIR`, else `~/.local/state/wtop`. Claims go in its `sent` folder. */
export const stateDir = (env: NodeJS.ProcessEnv = process.env, home = homedir()) =>
  env.WTOP_STATE_DIR || `${home}/.local/state/wtop`;

export interface Ledger {
  /** Milliseconds until wtop may act on the session again; 0 when it may now. */
  wait: (id: string) => Promise<number>;
  /** Claims the session for the cooldown, or throws when it is claimed. Of two claims at once, one fails. */
  claim: (id: string) => Promise<void>;
  /** Gives back a claim when nothing ran after all. */
  release: (id: string) => Promise<void>;
}

/** The file operations a claim needs. Tests pass their own; each set stands for one process. */
export interface Files {
  /** Creates an empty file only if nothing is there, in one step. False when something is. */
  create: (path: string) => Promise<boolean>;
  /** When the file last changed, or undefined when it is missing. */
  modified: (path: string) => Promise<number | undefined>;
  remove: (path: string) => Promise<void>;
}

const code = (error: unknown) => (error as NodeJS.ErrnoException).code;

export const diskFiles: Files = {
  async create(path) {
    try {
      await (await open(path, "wx")).close(); // "wx" fails if the file exists, so two creators cannot both get it
      return true;
    } catch (error) {
      if (code(error) === "EEXIST") return false;
      throw error;
    }
  },
  modified: async (path) => (await stat(path).catch(() => undefined))?.mtimeMs,
  remove: (path) => unlink(path).catch((error) => (code(error) === "ENOENT" ? undefined : Promise.reject(error))),
};

/** Why wtop refuses to act on the session again yet. */
export function recentlySent(id: string, waitMs: number): Error {
  const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
  return new Error(
    `wtop sent to or opened session ${id.slice(0, 8)} moments ago, and Claude Code may not list it as running yet. ` +
      `Try again in ${minutes} min, so wtop cannot start a second copy.`,
  );
}

const busy = (id: string) => new Error(`another wtop is claiming session ${id.slice(0, 8)} right now. Try again soon`);

// Claims through the same Files wait for each other in this process, so only the lock below decides across processes.
const queues = new WeakMap<Files, Map<string, Promise<unknown>>>();

function serial<T>(files: Files, key: string, task: () => Promise<T>): Promise<T> {
  const queue = queues.get(files) ?? new Map<string, Promise<unknown>>();
  queues.set(files, queue);
  const result = (queue.get(key) ?? Promise.resolve()).then(task);
  const settled = result.catch(() => {});
  queue.set(key, settled);
  void settled.then(() => queue.get(key) === settled && queue.delete(key));
  return result;
}

export function createLedger(dir = `${stateDir()}/sent`, cooldown = COOLDOWN_MS, now = Date.now, files = diskFiles) {
  const file = (id: string) => {
    if (!SESSION_ID.test(id)) throw new Error(`"${id.slice(0, 8)}" is not a full session id`);
    return `${dir}/${id.toLowerCase()}`;
  };
  // Capped, so a clock that jumped back cannot hold a session for longer than the cooldown.
  const left = (since?: number) =>
    since === undefined ? 0 : Math.min(cooldown, Math.max(0, since + cooldown - now()));

  /**
   * Replaces an expired claim. Only the holder of the lock may remove a claim, and it looks again while holding it, so
   * a takeover can never remove a claim another sender has just made. A stale lock is removed, and that removal is the
   * one step left that two processes could race on, only after a crash.
   */
  async function takeOver(id: string, path: string): Promise<void> {
    const lock = `${path}.lock`;
    if (!(await files.create(lock))) {
      const since = await files.modified(lock);
      if (since !== undefined && Math.abs(now() - since) > LOCK_STALE_MS) await files.remove(lock);
      throw busy(id);
    }
    try {
      const wait = left(await files.modified(path));
      if (wait > 0) throw recentlySent(id, wait);
      await files.remove(path);
      if (!(await files.create(path))) throw recentlySent(id, cooldown);
    } finally {
      await files.remove(lock);
    }
  }

  const ledger: Ledger = {
    wait: async (id) => left(await files.modified(file(id))),
    claim: async (id) => {
      const path = file(id);
      await serial(files, path, async () => {
        await mkdir(dir, { recursive: true });
        if (await files.create(path)) return;
        const wait = left(await files.modified(path));
        if (wait > 0) throw recentlySent(id, wait);
        await takeOver(id, path);
      });
    },
    release: async (id) => await files.remove(file(id)),
  };
  return ledger;
}
