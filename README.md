# Claude sessions dashboard

A local, read-only web page listing every Claude Code session on this computer.

Run this from the repository folder (needs [Deno](https://deno.com) and Claude Code):

```sh
deno task start
```

Then open <http://127.0.0.1:4747>. Press `Ctrl+C` to stop it. Run `deno task test` for the tests.

- The page updates as soon as files under `~/.claude` change, with a check every 5 seconds as a fallback.
- **Turn on notifications** gives a desktop notification when a session starts needing you. The tab must stay open.
- The server listens on `127.0.0.1` only, and its Deno permissions allow no other network access.
- The session list comes from `claude agents --json --all`.
- Recaps, last messages, PR links, and "waiting on you" notes come from files under `~/.claude`. Those formats are
  undocumented, so a Claude Code update can make these details disappear.
