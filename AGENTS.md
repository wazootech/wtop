# AGENTS.md

## Repository

`wazootech/wtop`: the `wtop` command and its local web view. See `README.md`.

## Parent workspace rules

This repo lives in `repos/wtop/` of the Wazoo multi-repo workspace. The workspace root's
[`AGENTS.md`](https://github.com/wazootech/workspace/blob/main/AGENTS.md) applies, including code-health standards and
worktrees for all changes.

## Design

- The CLI is the product. The web view is a layer on the same core, so facts it shows should be available from `wtop`.
- Follow Unix conventions: data on stdout, errors on stderr, meaningful exit codes, plain output when piped.
- The JSON format in `docs/json.md` is a public contract.
- Reading commands never change anything; only `send` and `open` act, when asked, for one session. Action code lives in
  `src/actions/`, and only `src/commands/send.ts`, `src/commands/open.ts`, `src/commands/live-send.ts`, and
  `src/web/send.ts` may import it. Only `open.ts` may import the terminal launcher in `src/actions/launch/`. Only
  `src/cli.ts` may import the send and open commands and `live-send.ts`, and only `src/commands/web.ts` may load
  `src/web/send.ts`, all four only with `import()`, so no other command loads action code. The live view gets its `o`
  key through the `Opener` interface and, under `wtop --send`, its `s` key through `Sender`. The web view and the live
  view send through the same checks, `prepareSend` in `src/actions/prepare.ts`. `lint:imports` enforces all of it.
- The web view is read-only unless started with `wtop web --send`, and the live view unless started with `wtop --send`. Every request that acts passes the checks in
  `src/web/guard.ts` (POST, JSON, same Origin, the per-process token) after the Host and login checks in
  `src/web/access.ts`. Never treat `Tailscale-User-Login` as proof against programs on this computer.
- Run programs with an argument array, never through a shell. Never write a message someone sends to a file or log.
- A value from Claude Code's files (a folder, an id) never goes into a command line that a terminal, a shell, or
  `cmd.exe` parses. Start the program in the folder instead, and check ids against a strict pattern. A `{cwd}` in
  `--terminal` or `WTOP_TERMINAL` puts the folder in one argument of the program named there, so it is refused after a
  shell, an interpreter, or a program that hands its words to a shell (`ssh`, `wsl`). The one exception is the macOS
  `.command` script: `/bin/sh` runs it, and the folder in it is single-quoted by `quotePosix`.
- Conversation text stays out of JSON unless `--full` is passed.
- Claude Code's files are untrusted and undocumented: narrow them from `unknown`, and treat every field as optional.
- Only `src/claude/` knows Claude Code's formats.
- Claude Code is not open source. [anthropics/claude-code](https://github.com/anthropics/claude-code) is public but
  holds no source code for the CLI (its license reserves all rights). It has the issue tracker, plugins, mod examples,
  and [`CHANGELOG.md`](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md). Search the changelog to find
  when a command, flag, or output wtop depends on changed (`claude agents --json`, `claude attach`, `claude stop`,
  `--bg`, `--resume`), and cite the entry in the pull request.
- One runtime dependency: [`tui`](https://github.com/vercel-labs/tui), pinned exactly, for the live view's terminal
  handling and drawing. Only `src/tui/draw.ts` may import it (`lint:imports` enforces it), so an API change touches one
  file. Everything else in the live view builds plain lines. Add no other dependency. `jq` stays optional, needed only
  for custom panels.
- Import across folders with the `@/` alias for `src/`, never `../`. `lint:imports` enforces it.
- Never commit real session data, including in tests and screenshots.
- The web view follows wazoo.dev's [`DESIGN.md`](https://wazoo.dev/DESIGN.md) and styles with the `--wz-*` tokens in
  `src/web/assets/tokens.css`, a copy of wazoo.dev's `design-system/tokens.css`, in compact density. To change a token, change
  wazoo.dev and copy the file again.

## Verification

```sh
bun install --frozen-lockfile --ignore-scripts
bun run ci
```
