# AGENTS.md

## Repository

`wazootech/wazootop`: the `wtop` command and its local web view. See `README.md`.

## Parent workspace rules

This repo lives in `repos/wazootop/` of the Wazoo multi-repo workspace. The workspace root's
[`AGENTS.md`](https://github.com/wazootech/workspace/blob/main/AGENTS.md) applies, including code-health standards and
worktrees for all changes.

## Design

- The CLI is the product. The web view is a layer on the same core, so facts it shows should be available from `wtop`.
- Follow Unix conventions: data on stdout, errors on stderr, meaningful exit codes, plain output when piped.
- The JSON format in `docs/json.md` is a public contract.
- Reading commands never change anything; only `send` (and later `open`) act, when asked, for one session. Action code
  lives in `src/actions/`, and only `src/commands/send.ts` may import it. `lint:imports` enforces it.
- Run programs with an argument array, never through a shell. Never write a message someone sends to a file or log.
- Conversation text stays out of JSON unless `--full` is passed.
- Claude Code's files are untrusted and undocumented: narrow them from `unknown`, and treat every field as optional.
- Only `src/claude/` knows Claude Code's formats.
- No runtime dependencies. `jq` is the one optional exception, needed only for custom panels.
- Import across folders with the `@/` alias for `src/`, never `../`. `lint:imports` enforces it.
- Never commit real session data, including in tests and screenshots.

## Verification

```sh
bun install --frozen-lockfile --ignore-scripts
bun run ci
```
