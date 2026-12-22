---
name: revu-resolve
description: Work through open revu review comments by changing the code and resolving each thread
user-invocable: true
---

# revu-resolve

Reads the open comment threads from revu, makes the requested changes, and closes each thread with a short note.

## Arguments

- `thread-id` (optional): handle only this thread (full ID or 8-character prefix).

## Commands

```
revu agent list [--status open|resolved|dismissed] [--json]
revu agent reply <id> --body "<text>"
revu agent resolve <id> [--summary "<text>"]
revu agent dismiss <id> [--reason "<text>"]
```

All agent commands act on the diff target last opened in the browser. Add `--target <ref>` right after `agent` (e.g. `revu agent --target main list`) to pick another one.

## Thread format

`revu agent list --status open --json` returns threads with:

- `kind`: `line` (has `filePath`, `side` `new`/`old`, `startLine`, `endLine`), `file` (the whole `filePath`), or `general` (`filePath` is `__general__`)
- `comments`: ordered list with `author.type` `user` or `agent` and a markdown `body`
- `anchorContent`: the lines as they were when the comment was written

## Steps

1. Run `which revu`; if it is missing, tell the user how to install it (`pnpm install && pnpm build && npm link` in `~/Documents/sources/revu`) and stop.
2. Load open threads with `revu agent list --status open --json`. If a `thread-id` was given, keep only that thread. If none are open, say so and stop.
3. Decide per thread:
   - `general` threads are overall remarks. Leave them alone unless they ask for a concrete change.
   - If the newest comment is an agent question that the user has not answered yet, skip the thread; it is waiting on the user.
   - A comment tagged `[question]`: investigate and answer it via `revu agent resolve <id> --summary "<answer>"` without changing code, unless the answer shows a change is needed.
   - Everything else, including `[nit]`, `[suggestion]`, `[must-fix]` and questions phrased like "should we…?", is a request to change something. Do it.
   - If you can't tell what is wanted, ask with `revu agent reply <id> --body "<question>"` and move on.
   - If you deliberately won't make the change, explain why with `revu agent dismiss <id> --reason "<why>"`.
4. Before editing, read the whole file around the referenced lines. Line numbers refer to the `new` side unless `side` is `old`. If the code has moved, find it using `anchorContent`.
5. After a change, close the thread: `revu agent resolve <id> --summary "<what changed>"`.
6. Finish with `revu agent list` and tell the user what you resolved, dismissed or asked about. The browser updates by itself within a couple of seconds.
