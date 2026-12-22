---
name: revu-diff
description: Open the revu diff viewer in the browser to see your changes
user-invocable: true
---

# Revu Diff Skill

You are opening the revu diff viewer so the user can see their changes in the browser.

## Arguments

- `ref` (optional): Git ref to diff (e.g. `main..feature`, `HEAD~3`) or a GitHub PR URL (e.g. `https://github.com/owner/repo/pull/123`). Defaults to working tree changes.

## Instructions

1. Check that `revu` is available: run `which revu`. If not found, tell the user to run `pnpm install && pnpm build && npm link` in `~/Documents/sources/revu`.
2. Run `revu <ref>` (or just `revu` if no ref) using the Bash tool with `run_in_background: true`:
   - The CLI handles everything: if an instance is already running for this repo it reuses it and opens the browser, otherwise it starts a new server and opens the browser.
   - Do NOT use `&` or `--quiet` — let the Bash tool handle backgrounding.
3. Wait 2 seconds, then run `revu list --json` to get the port.
4. Tell the user revu is running. Print the URL and keep it short — don't show session IDs, hashes, or other internals. Example:

   > Revu is running at http://localhost:5491
   >
   > When you're ready:
   > - Leave comments on the diff in your browser, then run **/revu-resolve** to fix them
   > - Or run **/revu-review** to get an AI code review
