# JSON format, version 1

`--json` prints one JSON object per line. Every object has a `v` field with the format version. New fields can appear
without a version change, so ignore ones you do not know. Renaming or removing a field raises the version.

A field with no value is left out. Times are ISO 8601 strings in UTC.

## Session record

Printed by `wtop ls --json` and `wtop show <id> --json`.

| Field           | Type     | Meaning                                                       |
| --------------- | -------- | ------------------------------------------------------------- |
| `v`             | number   | Format version                                                |
| `id`            | string   | Session id                                                    |
| `name`          | string   | Session name                                                  |
| `title`         | string   | Title that summarizes the conversation                        |
| `status`        | string   | `needs`, `working`, `recent`, `parked`, or `done`             |
| `state`         | string   | The raw state reported by Claude Code                         |
| `kind`          | string   | `interactive` or `background`                                 |
| `folder`        | string   | Last part of the working directory                            |
| `cwd`           | string   | Working directory                                             |
| `startedAt`     | string   | When the session started                                      |
| `lastActivity`  | string   | Last message                                                  |
| `waitingSince`  | string   | When it started waiting on you                                |
| `model`         | string   | Model of the last reply                                       |
| `contextTokens` | number   | Context size                                                  |
| `compacted`     | boolean  | The size comes from a compaction, not yet measured by a reply |
| `subagents`     | number   | Subagents the session has started                             |
| `problem`       | string   | `interrupted` or `error`, when the last turn did not finish   |
| `pullRequests`  | string[] | Linked pull request URLs, most recent first                   |
| `attach`        | string   | Command that opens a background session                       |
| `messages`      | object   | Only with `--full`                                            |
| `panel`         | string   | The panel, with custom panels or `wtop ls --panel`            |

`messages` can hold `needs`, `nextStep`, `recap`, `lastPrompt`, `lastReply`, `currentStep`, `detail`, and `problem`
(the error text). All are strings taken from the conversation. Long ones are cut off.

## Closed session record

Printed by `wtop ls --closed --json`, one per session closed in the last 30 days (or `--since`), newest first. A closed
session is an interactive terminal session whose transcript is still on disk and that `wtop ls` does not list. It is a
separate record, not a status: it has no `status`, `state`, or `kind`, and `wtop ls --json` never prints one.

| Field          | Type     | Meaning                                                                  |
| -------------- | -------- | ------------------------------------------------------------------------ |
| `v`            | number   | Format version                                                           |
| `id`           | string   | Session id                                                               |
| `title`        | string   | Title that summarizes the conversation                                   |
| `folder`       | string   | Last part of the working directory                                       |
| `cwd`          | string   | Working directory the session started in, as its transcript records it   |
| `lastActivity` | string   | Last message, or when the transcript last changed                        |
| `model`        | string   | Model of the last reply                                                  |
| `pullRequests` | string[] | Linked pull request URLs, most recent first                              |
| `resume`       | string   | `claude --resume <id>`, to run in `cwd`                                  |
| `resumeIn`     | object   | `posix` and `powershell`: `resume` run from `cwd`, quoted for that shell |
| `messages`     | object   | Only with `--full`, as in the session record                             |

`cwd` comes from the transcript, so treat it as untrusted. `resumeIn` is left out when `cwd` holds control characters
or direction marks. wtop shows these commands and never runs them.

## Change event

Printed by `wtop watch --json`.

| Field            | Type   | Meaning                                        |
| ---------------- | ------ | ---------------------------------------------- |
| `v`              | number | Format version                                 |
| `event`          | string | `added`, `changed`, or `removed`               |
| `previousStatus` | string | The status before, for `changed` and `removed` |
| `session`        | object | The session record, as above                   |

An event is `changed` when the status changes, or when a waiting session asks for something different. `--status` and
`--folder` apply to the session as it is now (as it was, for `removed`).

## Send result

Printed by `wtop send <id|name> <message> --json`, once, after the command runs (or instead of running it, with
`--print`). Added after version 1 shipped; it does not change the records above. A refusal, such as a running, unknown,
or ambiguous session, prints no record: the reason goes to stderr and the exit code is `1` (or `2` for a usage mistake).

| Field      | Type     | Meaning                                                                                       |
| ---------- | -------- | --------------------------------------------------------------------------------------------- |
| `v`        | number   | Format version                                                                                |
| `id`       | string   | The full session id given to `claude --resume`                                                |
| `cwd`      | string   | The folder the command runs in                                                                |
| `command`  | string[] | The arguments, starting with `claude`. The message, the last one, only with `--full`          |
| `outcome`  | string   | `printed`, `sent`, `copy` (Claude Code started a copy; exit code `1`), or `failed` (exit `1`) |
| `exitCode` | number   | The exit code of `claude`, when it ran                                                        |
