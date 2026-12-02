// The shapes of Claude Code's ids. They are Claude Code's format, so they live here (only src/claude/ knows its
// formats), and wtop checks every id against them before it names a file or goes into a command.

/** A session id: the name of its transcript file, and what `claude --resume` takes. */
export const SESSION_ID_SOURCE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const SESSION_ID = new RegExp(`^${SESSION_ID_SOURCE}$`, "i");

/** The short id `claude agents` lists for a background session, which `claude attach` and `claude stop` take. It
 * starts with a letter or digit, so it is never read as an option. */
export const BACKGROUND_ID = /^[0-9a-z][0-9a-z_-]{0,63}$/i;
