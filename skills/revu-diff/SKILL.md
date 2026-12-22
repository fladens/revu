---
name: revu-diff
description: Open the revu review UI in the browser for the current repository's changes
user-invocable: true
---

# revu-diff

Opens revu so the user can review changes and leave comments in the browser.

## Arguments

- `ref` (optional): what to compare: `main`, `HEAD~3`, `main..feature`, `staged`, `unstaged`. Defaults to uncommitted changes.

## Steps

1. Run `which revu`. If it is missing, tell the user to run `pnpm install && pnpm build && npm link` in `~/Documents/sources/revu` and stop.
2. Start or reuse the server with the Bash tool and `run_in_background: true`: `revu <ref>`, or plain `revu` without a ref. Don't append `&`. If a server already runs for this repo, the command switches it to the ref and opens the browser.
3. After about 2 seconds, run `revu list --json` and take the `url` of the entry whose `repoRoot` is this repository.
4. Reply briefly with the URL and the next steps, for example:

   > revu is open at http://localhost:5491
   >
   > Comment in the browser, then run **/revu-resolve** to address the comments, or **/revu-review** for an agent review.
