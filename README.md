# wazootop

`top` for your coding agents. See every session on your computer, which ones are waiting on you, and what to do next,
from the terminal or a local web view. It currently supports [Claude Code](https://claude.com/claude-code).

Owner: [@EthanThatOneKid](https://github.com/EthanThatOneKid). Status: private, pre-release.

## Install

Needs [Bun](https://bun.com) 1.4.5 or newer and Claude Code. Set up, check, and test with one command:

```sh
bun install --frozen-lockfile && bun run ci
```

To put `wtop` on your PATH, run `bun link` in the repository folder.

## Use

```sh
wtop ls                      # sessions, longest-waiting first
wtop ls --status needs       # only what is waiting on you
wtop show <id|name>          # everything about one session
wtop watch --status needs    # a line each time a session starts waiting
wtop web                     # the web view at http://127.0.0.1:4747
wtop --help
```

It composes with other tools. Piped output is tab-separated (id, status, last activity, folder, title), and `--json`
prints one [record per line](docs/json.md):

```sh
wtop ls --status needs --json | jq -r .folder | sort | uniq -c
wtop watch --status needs --json | while read -r event; do ./notify.sh "$event"; done
```

Data goes to stdout and errors to stderr. Exit codes are `0` for success, `1` for failure, and `2` for a usage
mistake. Color is used only in a terminal, and never when `NO_COLOR` is set.

## Statuses

| Status    | Meaning                                                                 |
| --------- | ----------------------------------------------------------------------- |
| `needs`   | Waiting on a permission, a question, or something else only you can do. |
| `working` | A turn is running.                                                      |
| `recent`  | Idle, with activity in the last day.                                    |
| `parked`  | Idle for more than a day.                                               |
| `done`    | A finished background session.                                          |

## Web view

The web view groups the same sessions into cards, with search, a folder filter, and desktop notifications when a
session starts needing you. Notifications need the tab to stay open.

To start it at every Windows login, with no window:

```powershell
.\autostart.ps1          # start now, and at every login
.\autostart.ps1 -Remove  # stop it and undo
```

Run it from the folder the server should run from, and again after moving that folder or pulling server changes. The
hidden server keeps no log, so to see errors, remove it and run `wtop web`.

## Privacy

- wazootop only reads. It never changes a session or sends data anywhere.
- JSON output leaves out conversation text unless you pass `--full`. Titles, folder paths, and pull request links are
  included, and titles summarize the conversation.
- `wtop show` and the web view display conversation text, since that is their purpose.
- The web view listens on `127.0.0.1` only, rejects other `Host` headers, serves only `GET` requests, and its content
  security policy blocks loading anything external. Other programs on your computer can still read it.

## How it works

The session list comes from `claude agents --json --all`. Everything else comes from files under `~/.claude` (or
`CLAUDE_CONFIG_DIR`). Those file formats are undocumented, so a Claude Code update can make details disappear.

```
src/claude/    reads Claude Code's list and files
src/core/      the session record, grouping, ordering, and live updates
src/commands/  the wtop commands
src/web/       the web view
```

## Platforms

Developed on Windows. CI runs the tests on Linux and Windows; reading real sessions on Linux and macOS has not been
tried yet.
