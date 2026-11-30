# Claude sessions dashboard

A local, read-only web page listing every Claude Code session on this computer.

Needs [Bun](https://bun.sh) and Claude Code. From the repository folder:

```sh
bun install
bun start
```

Then open <http://127.0.0.1:4747>. Press `Ctrl+C` to stop it.

### Start at login (Windows)

```powershell
.\autostart.ps1          # start now, and at every login, with no window
.\autostart.ps1 -Remove  # stop it and undo
```

Run it from the folder you want the server to run from, and run it again if that folder moves. While it is running,
`bun start` cannot use the same port. After pulling changes to the server, run `.\autostart.ps1` again to restart it.
The hidden server keeps no log, so to see errors, remove it and use `bun start`.

For development, `bun test` runs the tests and `bun run check` runs the type checker, formatter check, and linter.

## What it shows

| Group | Meaning |
| --- | --- |
| Needs you | Waiting on a permission, a question, or something else only you can do. Longest wait first. |
| Working | A turn is running. |
| Recent | Idle, with activity in the last day. |
| Parked | Idle for more than a day. Collapsed by default. |
| Done | Finished background sessions. Collapsed by default. |

Each card can show the next step from Claude's latest recap, a flag when the last turn was interrupted or hit an API
error, the model, context size, subagent count, your last message, and linked pull requests.

**Turn on notifications** gives a desktop notification when a session starts needing you. The tab must stay open.

## How it works

- The session list comes from `claude agents --json --all`.
- Everything else comes from files under `~/.claude`. Those formats are undocumented, so a Claude Code update can make
  these details disappear.
- The page updates as soon as those files change, with a check every 5 seconds as a fallback.
- The server listens on `127.0.0.1` only, rejects other `Host` headers, and serves only `GET` requests. The page's
  content security policy blocks loading anything external.
