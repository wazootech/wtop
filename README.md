# wtop

`top` for your coding agents. See your running and background sessions, which ones are waiting on you, and what to do next,
from the terminal or a local web view. It currently supports [Claude Code](https://claude.com/claude-code).

Owner: [@EthanThatOneKid](https://github.com/EthanThatOneKid). Status: pre-release.

![The wtop live view in a terminal: sessions grouped by status, with the one that needs you opened.](docs/screenshots/tui.svg)

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/web-light.png" />
  <img alt="The wtop web view: the same sessions grouped by status, in the browser." src="docs/screenshots/web-dark.png" />
</picture>

The pictures use made-up sessions. To draw them again after changing a view, run `bun run screenshots` (it needs Chrome
or Edge; set `CHROME` to its path if it is somewhere else).

## Install

Needs [Bun](https://bun.com) 1.4.5 or newer and Claude Code. Clone the repository and put `wtop` on your PATH:

```sh
git clone https://github.com/wazootech/wtop
cd wtop
bun link
```

To work on it, set up, check, and test with one command:

```sh
bun install --frozen-lockfile && bun run ci
```

## Use

```sh
wtop                         # live view, like top
wtop ls                      # sessions, longest-waiting first
wtop ls --status needs       # only what is waiting on you
wtop ls --closed             # sessions closed in the last 30 days, and how to resume them
wtop show <id|name>          # everything about one session
wtop watch --status needs    # a line each time a session starts waiting
wtop web                     # the web view at http://127.0.0.1:4747, or the next free port
wtop web --tailnet --allow alice@example.com   # also readable from your phone, through tailscale serve
wtop web --send              # the web view can also send to a session that is not running
wtop --send                  # so can the live view, with the s key
wtop config                  # the default panels, as a config file to edit
wtop send <id|name> <message> # continue a session that is not running, after asking
wtop open <id|name>          # open a session in a new terminal window, after asking
wtop --help
```

It composes with other tools. Piped output is tab-separated (id, status, last activity, folder, title), and `--json`
prints one [record per line](docs/json.md):

```sh
wtop ls --status needs --json | jq -r .folder | sort | uniq -c
wtop watch --status needs --json | while read -r event; do ./notify.sh "$event"; done
```

`wtop ls --closed` lists interactive sessions you have closed whose transcripts are still on disk, newest first.
`--since 12h` (or `90m`, `2w`) changes how far back it looks; it cannot go further than the transcripts Claude Code keeps.
`--folder` applies; `--status` and `--panel` do not. Piped, each line is the full id, last activity, folder, and title.
With `--json`, each record includes `resume` (`claude --resume <id>`) and the same command run from the session's folder,
quoted for POSIX shells and for PowerShell. wtop never runs it:

```sh
wtop ls --closed --json | jq -r 'select(.folder == "api") | .resumeIn.posix' | head -1
```

## Send to a session

`wtop send <id|name> <message>` gives a session that is **not running** a new prompt. It runs
`claude --resume <full-id> --bg -- <message>` in the session's folder, so Claude Code continues the conversation in the
background under the same ID. Find the session with `wtop ls` or `wtop ls --closed`; `claude attach <id>` opens it
afterwards.

```sh
wtop send 3f2a1b9c "run the tests again and fix what fails"
wtop send 3f2a1b9c --print "..."          # print the command instead of running it
cat prompt.md | wtop send 3f2a1b9c --yes - # - reads the message from stdin
```

- It acts on one session, and only when you run it. It shows the exact command first and asks. Without a terminal, or
  with the message on stdin, it needs `--yes`. `--shell posix` or `--shell powershell` picks how the shown command is
  quoted (PowerShell on Windows by default, unless `SHELL` or `MSYSTEM` is set).
- It refuses a session that `claude agents --json` reports as active, because Claude Code would start a copy instead.
  That includes a finished background session: Claude Code can go on listing one as active for a long time (more than
  15 minutes has been seen; how long is not documented). `claude stop <id>` stops it and keeps its conversation, and
  wtop's refusal names that command. Reply to a running session in the session, or with Remote Control. wtop never
  answers a permission prompt and never types into a running session.
- After sending to a session, or opening a closed one, wtop refuses to send to it or open it again for 5 minutes, and
  says so. A session woken seconds earlier may not be listed as active yet, and a second send then started a copy. The
  claim is an empty file named after the session id in `~/.local/state/wtop/sent/` (or `$WTOP_STATE_DIR/sent/`),
  shared by `wtop send`, `wtop open`, `wtop web --send`, and `wtop --send`. Deleting it ends the wait. When `claude` cannot start,
  such as for a message too long for the command line (about 32,000 characters on Windows), wtop says why and keeps no
  claim.
- If Claude Code starts a copy anyway, wtop says so and exits with `1`. The copy has the message; `claude agents` lists
  it.
- It refuses an unknown or ambiguous id or name, and a session whose folder no longer exists.
- `claude` runs by its full path from your PATH, with the id and message as separate arguments, never through a shell.
  On Windows, `claude` must be `claude.exe`: a `.cmd` shim would pass the message through `cmd.exe`.
- `--json` prints a [result record](docs/json.md#send-result). It leaves the message out unless you pass `--full`.

## Open a session

`wtop open <id|name>` opens a session in a **new terminal window**, in the session's folder, under the same session ID.
For a background session it runs `claude attach <id>`, and for a closed interactive session (see `wtop ls --closed`)
`claude --resume <full-id>`. wtop starts the terminal and nothing more: it sends no message and never answers a prompt.

```sh
wtop open 3f2a1b9c             # shows the command, asks, then opens the window
wtop open nightly --print      # print the command instead of running it
wtop open 3f2a1b9c --yes       # no question (needed without a terminal)
```

- It refuses a session that is running in a terminal already, since opening it again would start a second copy, and
  says which folder it runs in. Switch to that terminal, or use Remote Control. It also refuses an unknown or ambiguous
  id or name, a session whose folder no longer exists, and a folder or id with control characters or direction marks.
- A closed session waits 5 minutes after wtop sent to it or opened it, and opening one claims it the same way, so a
  send right after an open waits too (see [Send to a session](#send-to-a-session)).
- It shows the exact command first and asks, as `wtop send` does. `--print` prints it and runs nothing, and `--shell`
  picks the quoting. On macOS the command opens a script, and the shown text includes what the script runs.
- The terminal is Windows Terminal (`wt.exe`) on Windows, or else a console window through `cmd.exe /c start`;
  Terminal.app on macOS; and on Linux the first of `$TERMINAL`, `x-terminal-emulator`, `gnome-terminal`, `konsole`, and
  `xterm`. If there is none, it prints the command to run yourself and exits with `1`.
- `--terminal` or `WTOP_TERMINAL` names another terminal, as words or a JSON array. `{cwd}` in a word becomes the
  folder, and a word that is exactly `{command}` becomes the command, which otherwise goes last. It is a list of
  arguments, never run through a shell: `WTOP_TERMINAL='["kitty", "--directory", "{cwd}"]'`. The terminal already
  starts in the session's folder, so most need no `{cwd}`. `{cwd}` after a shell or interpreter, as in
  `["bash", "-c", "cd {cwd}"]` or `pwsh -Command`, or after a program that hands its words to a shell (`ssh`, `wsl`), is
  refused, since the folder would be read as code. On Windows, `cmd.exe` and batch files are refused.
- The folder comes from a transcript, so it never goes into a command line that a terminal or `cmd.exe` parses. The
  terminal starts in the folder instead (gnome-terminal and konsole are also given it as one argument), and the command
  holds only the full path of `claude`, fixed words, and an id checked to contain only letters, digits, and dashes. The
  one exception is macOS: the folder goes into a one-use script that `/bin/sh` runs, inside single quotes (a `'` in it
  written as `'\''`), and the script deletes itself when it runs. On Windows, `claude` must be `claude.exe`, as for
  `wtop send`.
- In the live view, `o` does the same for the selected session, and asks the same way.

Data goes to stdout and errors to stderr. Exit codes are `0` for success, `1` for failure, and `2` for a usage
mistake. Color is used only in a terminal, and never when `NO_COLOR` is set.

## Live view

Bare `wtop` shows your sessions in the terminal and keeps them current, grouped the way the web view groups them: ◆ Needs
you, ◐ Working, ● Recent, ○ Parked, ✓ Done, and ◌ Closed (sessions closed in the last 30 days, with the command that
resumes them). Each row shows the title, what it is waiting on or doing, the folder, and the age. Opening a row shows its
text, facts, and pull requests in place. `--status` and `--folder` narrow it; `--status` leaves out Closed.

| Key                          | Action                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `q`, Ctrl-C                  | Quit                                                                                              |
| `j`, `k`, arrows, PgUp, PgDn | Move between headings and rows. The cursor stays on its session when rows reorder.                |
| Enter, Space                 | Open or close the heading or row under the cursor. An open row includes conversation text         |
| `l`, right                   | Open                                                                                              |
| `h`, left, Esc               | Close the row; on a closed row or heading, close its group                                        |
| `/`                          | Search titles, folders, and session text as you type. Enter keeps it, Esc clears it               |
| `f`                          | Show one folder, from a list                                                                      |
| `v`                          | Compact or comfortable rows (each row's headline on its own line)                                 |
| `1` to `9`, `0`              | Show one panel by its position. `0` shows everything: every panel, no search or folder filter     |
| `r`                          | Refresh now                                                                                       |
| `o`                          | Open the selected session in a new terminal, after asking (see [Open a session](#open-a-session)) |
| `s`                          | With `wtop --send`, write to a done or closed session (see below)                                 |
| Ctrl-Z                       | Suspend                                                                                           |
| `?`                          | Help                                                                                              |

Without a terminal (a pipe, or `TERM=dumb`), it prints the sessions once, as `wtop ls` does, and exits. With
`NO_COLOR` there is no color; `›` marks the cursor either way. Narrow terminals drop what a row is waiting on or doing,
then the folder. A `SIGTERM` or `SIGHUP` restores the terminal and then ends the process.

`wtop --send` lets `s` send a message to the selected session, on the same rows as the web view's message box: finished
background sessions and closed ones. The message field at the bottom takes every key until Enter or Esc; Esc keeps the
draft for that session. A paste arrives as one line. Enter shows the exact command with the start of the message and
the folder it runs in, and only `y` sends. Every check `wtop send` makes runs when the command is shown and again on
`y`, so a session that started meanwhile is refused. Afterwards the view says sent, copy, or failed, in the web view's
words, and never shows the message again. Without `--send`, the live view loads no code that acts.

When a session starts needing you, or asks for something new, the live view rings the terminal bell, as the web view
notifies. Sessions already waiting when it starts stay quiet. In terminals known to show a plain OSC 9 as a desktop
notification (iTerm2, kitty, WezTerm, Ghostty) it sends one too, with the title, folder, and what the session asks.
Inside tmux or screen, only the bell goes out. `--quiet` turns both off.

The terminal handling and drawing come from [`tui`](https://github.com/vercel-labs/tui), wtop's one runtime dependency.

## Custom panels

By default there is one panel per status. A config file replaces them with your own, each chosen by a
[`jq`](https://jqlang.org) query. This needs `jq` on your PATH; the default panels do not.

```toml
# ~/.config/wtop/config.toml
[[panel]]
name = "Needs you"
where = '.status == "needs"'
sort = '.waitingSince'

[[panel]]
name = "API: busy or broken"
where = '.folder == "api" and (.status == "working" or .problem != null)'

[[panel]]
name = "Parked"
where = '.status == "parked"'
collapsed = true
```

Start from the defaults with `wtop config > ~/.config/wtop/config.toml`. In PowerShell, use
`wtop config | Out-File -Encoding ascii "$HOME\.config\wtop\config.toml"`. Create the folder first.

| Setting     | Meaning                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------- |
| `name`      | Required, and unique. `Everything else` is reserved.                                           |
| `where`     | Required. A `jq` filter on a [session record](docs/json.md), the ones `wtop ls --json` prints. |
| `sort`      | A `jq` expression to sort by, ascending. Records without the field sort first.                 |
| `reverse`   | `true` to flip the order.                                                                      |
| `collapsed` | `true` to show only the heading and count until the panel is opened or chosen.                 |

- A session goes to the **first** panel that matches it. Sessions that match none appear under `Everything else`.
- The live view, `wtop ls`, and the web view share the panels. `wtop ls --panel <name>` prints one. Piped and JSON
  output include collapsed panels.
- `--status` and `--folder` filter sessions before they reach the panels. `wtop watch` does not use panels.
- Queries cannot see conversation text. Try one first: `wtop ls --json | jq 'select(.folder == "api")'`.
- Notifications still follow the `needs` status, whatever the panels say.
- The config is read from `--config <path>`, else `WTOP_CONFIG`, else `~/.config/wtop/config.toml`
  (`%USERPROFILE%\.config\wtop\config.toml` on Windows). It is never read from the current directory.
- The project used to be called wazootop. If `~/.config/wtop/config.toml` does not exist but
  `~/.config/wazootop/config.toml` does, that old file is read instead. When both exist, the new one wins. To
  migrate, move the file into `~/.config/wtop/`.
- Edits apply within about five seconds. If the config cannot be used, terminal commands stop with the reason, and the
  web view shows it above the default panels. A live view that is already open keeps its last list and shows the reason
  until the config is fixed.

## Statuses

| Status    | Meaning                                                                 |
| --------- | ----------------------------------------------------------------------- |
| `needs`   | Waiting on a permission, a question, or something else only you can do. |
| `working` | A turn is running.                                                      |
| `recent`  | Idle, with activity in the last day.                                    |
| `parked`  | Idle for more than a day.                                               |
| `done`    | A finished background session.                                          |

## Web view

The web view groups the same sessions by status, one row each. It opens in a compact view that fits more on screen;
the **View** button switches to a comfortable one, and your browser remembers the choice. Each row shows title,
status, folder, age, and one line saying what it is waiting on or doing next. In the compact view a row's status is its
shape, named by the group heading. An interrupted or failed session is marked on its row. Open a row for the full text,
model, context size, subagents, pull request links, and the command that opens a background session.

It updates live, with search (including text in closed rows), a folder filter, and desktop notifications when a session
starts needing you. Clicking a notification opens that session. Notifications need the tab to stay open.

After the status groups comes a collapsed **Closed** group: interactive sessions closed in the last 30 days, one row
each with title, folder, age, and `claude --resume <id>`. Open a row to copy that command, run from the session's
folder, for a POSIX shell or for PowerShell. Closed sessions never count as needing you and never notify. The page only
copies the command; it does not run it, unless you start it with `--send` (below).

To start it at every Windows login, with no window:

```powershell
.\autostart.ps1          # start now, and at every login
.\autostart.ps1 -Remove  # stop it and undo
```

Run it from the folder the server should run from, and again after moving that folder or pulling server changes. The
hidden server keeps no log, so to see errors, remove it and run `wtop web`.

### Sending from the web view

`wtop web --send` adds a message box to closed sessions and finished background sessions. **Preview** shows the exact
command, `claude --resume <id> --bg -- '<message>'` with the message cut to 40 characters, and the folder it runs in;
only the **Send** click after it runs anything. The server makes every check `wtop send` makes, again, on that click:
it refuses a running session, an unknown or ambiguous id, a missing folder, control characters, and a session wtop sent
to or opened in the last 5 minutes. One session per request; nothing runs in bulk. At most 6 requests a minute are answered,
across all sessions. **Sent from here** lists what this server sent (time, session id, outcome, never the message) and
how many requests its checks refused. Without `--send`, the server answers `GET` requests only, as before.

What it defends against, and what it does not:

- **Web pages in your browser.** Any site you visit can make your browser send a request to `127.0.0.1:4747`, without
  seeing the answer. A request that acts must be a `POST` with `Content-Type: application/json`, an `Origin` header that
  exactly matches the page's own origin (a missing or `null` one is refused), `Sec-Fetch-Site: same-origin` when the
  browser sends it, and a random token in an `X-Wtop-Token` header. The token is made when the server starts and is
  only in the page itself, which other sites cannot read. A form or a plain cross-site request can carry none of these.
  The `Host` check still stops DNS rebinding, and the page's content security policy allows only its own script (by a
  per-response nonce), and no outside loads, frames, or form targets.
- **Your tailnet.** With `--tailnet`, sending also needs a login on your `--allow` list, set by Tailscale Serve.
- **Programs on this computer: not defended.** Any program that can connect to `127.0.0.1` can read the page and its
  token, set any header, including a fake `Tailscale-User-Login`, and send as you. A program running as you can already
  run `claude` itself, so on a computer only you use this adds nothing. On a computer shared with other accounts,
  do not use `--send`: they could start Claude Code with your permissions.
- Anyone who holds an allowlisted Tailscale account or your unlocked phone can send.

### From your phone

With [Tailscale](https://tailscale.com) on this computer and your phone, the web view can be read over your tailnet. It
is off unless you ask for it, and read-only unless you also pass `--send` (see
[Sending from the web view](#sending-from-the-web-view)). Name each Tailscale login that may read it:

```sh
wtop web --tailnet --allow alice@example.com
tailscale serve --bg 4747    # in another terminal; you run this yourself, wtop never does
```

Then open `https://<this computer>.<your tailnet>.ts.net` on the phone. `wtop web` prints the address.

When 4747 is taken, `wtop web` uses the next free port and prints the `tailscale serve --bg` command for it. A
`tailscale serve` you set up earlier for 4747 forwards to whatever now holds 4747 until you run that command, so run it,
or pass `--port 4747` to have `wtop web` fail instead of moving.

- [Tailscale Serve](https://tailscale.com/kb/1312/serve) forwards your tailnet's HTTPS requests to `127.0.0.1:4747` and
  adds the requester's login name. wtop answers a request only when that login is one you allowed. Find your login
  with `tailscale status`.
- `--allow` can repeat, or take a comma-separated list. Without one, `--tailnet` refuses to start.
- The address comes from `tailscale status`. Pass `--host <name>.ts.net` to set it, with `:<port>` if you serve on a
  port other than 443.
- Devices with tags get no login name from Tailscale, so they are refused.
- **Never use `tailscale funnel`** for this. Funnel puts the server on the public internet, and wtop refuses every
  request that comes through it.
- To stop sharing, stop `wtop web`, or turn Serve off with `tailscale serve --https=443 off` (`tailscale serve reset`
  clears all of your Serve settings).

## FAQ

### Where are my sessions?

`wtop ls` lists what
[`claude agents --json --all`](https://code.claude.com/docs/en/agent-view#list-sessions-as-json) reports: running
sessions, plus background sessions, including finished ones. An interactive session you have closed is not among them.
`wtop ls --closed` and the web view's Closed group list those from their transcripts in `~/.claude/projects`, with the
`claude --resume <id>` command to run from the session's folder.

The closed list leaves out sessions started by a script (`claude -p` or the Agent SDK), background sessions, subagents,
and forks of another session. It also leaves out any transcript a listed session is using. To see what it leaves out,
run `claude --resume` and press `Ctrl+A` to see every project.

Claude Code also deletes old transcripts. Its docs say, under
[Cleaned up automatically](https://code.claude.com/docs/en/claude-directory#cleaned-up-automatically):

> Claude Code deletes the files in the paths below once they're older than `cleanupPeriodDays`, as long as it can safely
> determine the retention period. The default is 30 days and the minimum is 1; setting `0` fails with a validation
> error.

Those paths include session transcripts. By default, transcripts of sessions you started or last continued in Claude
Desktop or Cowork are kept at any age (Claude Code 2.1.248 or later), with exceptions listed on the same page.

To keep transcripts longer, set
[`cleanupPeriodDays`](https://code.claude.com/docs/en/settings-reference#cleanupperioddays) in
`~/.claude/settings.json` before they age out. The docs suggest a large value for long retention:

```json
{
  "cleanupPeriodDays": 3650
}
```

If a listed session has no transcript, wtop still shows it, with its name in place of a title. The recap, next
step, your last message, model, context size, pull request links, and error notes are missing, and no subagents are
counted. A background session keeps what Claude Code's job files hold, such as what it is waiting on and its last
result. It also keeps the `claude attach` command, although Claude Code
[can refuse to open it](https://code.claude.com/docs/en/errors#this-sessions-saved-conversation-is-no-longer-on-disk).

## Brand

The web view follows the [Wazoo design system](https://wazoo.dev/DESIGN.md). The logo files in `src/web/assets/` belong
to Wazoo Technologies; see [brand guidelines](https://wazoo.dev/brand). It uses IBM Plex Mono and Inter when they are
installed, and your system fonts otherwise.

## Privacy

- Reading commands never change anything. Only `wtop send` and `wtop open` act, and only when you run them for one
  session, or press `o` in the live view (or `s` under `wtop --send`) and answer yes. Every other command and key only read, and show resume and
  attach commands for you to run. The web view only reads unless you start it with `wtop web --send`; then it can send
  to one session per confirmed click.
- `wtop open` starts a terminal running Claude Code in the session's folder. It sends no message and writes nothing,
  except on macOS a one-use script in your temporary folder that deletes itself.
- `wtop send` and the web view hand your message to Claude Code, which sends it to the model as any prompt would. wtop
  itself sends data nowhere and writes the message to no file or log. It writes only the session id of each send, and of
  each open of a closed session, as an empty file, to hold the 5-minute wait.
- JSON output leaves out conversation text unless you pass `--full`. Titles, folder paths, and pull request links are
  included, and titles summarize the conversation.
- `wtop show`, the live view's open rows, and the web view display conversation text, since that is their purpose.
- The web view listens on `127.0.0.1` only (port 4747, or the next free port; `--port <n>` uses that port or fails),
  rejects other `Host` headers, serves only `GET` requests (unless started with `--send`, whose checks are listed under
  [Sending from the web view](#sending-from-the-web-view)), and its content security policy blocks loading anything
  external. Other programs on your computer can still read it. It refuses
  requests a proxy forwarded, such as through `tailscale serve`, except as the next point allows.
- With `--tailnet` (see [From your phone](#from-your-phone)), it also answers requests for your `*.ts.net` name that
  Tailscale Serve forwards from a login you allowed, and refuses all others, including Funnel. It trusts Tailscale's
  login header because Serve removes any copy a client sends. Programs on your computer can fake that header, so this
  shields you from your tailnet, not from them; they can read the web view either way, and send through it when it was
  started with `--send`. It logs nothing about requests; with `--send`, the page lists recent sends without their text.

## How it works

The session list comes from `claude agents --json --all`. Everything else comes from files under `~/.claude` (or
`CLAUDE_CONFIG_DIR`). Closed sessions come from the first and last 64 KB of each transcript changed within the time
asked for, read again only when the file changes. Those file formats are undocumented, so a Claude Code update can make details disappear.

```
src/claude/    reads Claude Code's list and files
src/core/      the session record, panels and their config, ordering, and live updates
src/commands/  the wtop commands
src/actions/   what `wtop send` and `wtop open` run; only those commands and src/web/send.ts may import it, and only
               `open` the terminal launcher in src/actions/launch/. Those three load only when used, so other commands
               never load it (`lint:imports` checks)
src/tui/       the live terminal view
src/web/       the web view; with --send, guard.ts checks each request and send.ts acts
```

## Platforms

Developed on Windows. CI runs the tests on Linux and Windows, including the live view in a pseudo-terminal. Suspending and
resuming with Ctrl-Z was checked on Linux. Reading real sessions on Linux and macOS, and the legacy Windows console, have
not been tried yet.

`wtop open` was checked on Windows 11 with Windows Terminal and with the `cmd.exe /c start` fallback. On macOS and Linux
it follows each terminal's documented arguments, and is tested only with a stand-in terminal. To check a desktop,
`WTOP_REAL_TERMINAL=1 bun test tests/terminal-real.test.ts` opens a real window with an invented command (never
`claude`) in a folder with an awkward name, and the window closes by itself.

## License

[MIT](LICENSE). The license does not cover the Wazoo name or logo.
