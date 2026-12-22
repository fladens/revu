---
name: revu-review
description: Review the current changes as an agent and post findings as revu comments
user-invocable: true
---

# revu-review

Reviews a diff and leaves the findings as revu comments the user can read and discuss in the browser.

## Arguments

- `ref` (optional): what to review (`main`, `HEAD~2`, `main..feature`, …). Defaults to uncommitted changes.
- `focus` (optional): limit the review to one area, e.g. `security`, `performance`, `errors`, `types`, `logic`, `naming`. Both arguments can be combined: `/revu-review main security`.

## Commands

```
revu agent --target <ref> diff
revu agent --target <ref> comment --file <path> --line <n> [--end-line <n>] [--side new|old] --body "<text>"
revu agent --target <ref> file-comment --file <path> --body "<text>"
revu agent --target <ref> general-comment --body "<text>"
revu agent --target <ref> list [--json]
```

Use `work` as the target for uncommitted changes. `--side old` is for comments on removed lines. Bodies are markdown.

## Steps

### 1. Prepare

1. Run `which revu`. If it is missing, tell the user to run `pnpm install && pnpm build && npm link` in `~/Documents/sources/revu` and stop.
2. Make sure a server runs for this repo, so the user can open the result later: run `revu list --json`. If no entry matches this repo's root, start one in the background with the Bash tool (`run_in_background: true`): `revu <ref> --no-open`.
3. Get the diff with `revu agent --target <ref> diff`. It already resolves merge bases and includes untracked files.

### 2. Understand the change

- Find the intent: commit messages (`git log --oneline` for the range), branch name, and any linked issue.
- Read the project's agent instructions (`AGENTS.md`, `CLAUDE.md`) at the root and in directories that contain changed files. Violations of those rules are valid findings; quote the rule.
- Read each changed file in full, not just the hunks. For changed signatures, exports, return types or behaviour, search for callers and check that they still work.
- Small diffs: go file by file. Larger diffs: group by area and start with the core logic. Every changed file gets reviewed; for mechanical repeated edits, verify the pattern once and then check the rest for deviations.

### 3. Look for real problems

Report issues that will actually bite:

- Code that won't compile or run: wrong imports, references, types
- Wrong behaviour: broken conditions, off-by-one, unhandled null or error paths, state that can't be left or isn't cleaned up
- Callers or consumers broken by the change
- Security problems at boundaries: unvalidated input, injection, missing authorization or tenant scoping, leaked secrets
- Incomplete changes: missing migration, config, client update, or tests for new behaviour

Skip style preferences, things a linter catches, pre-existing issues outside the diff, and speculative scenarios that won't happen in practice. Before posting, confirm each finding by re-reading the code or grepping; drop anything you can't back up.

### 4. Post comments

- Start each body with a severity tag: `[must-fix]` (bug, security, data loss), `[suggestion]` (clear improvement, missing test), or `[question]` (needs the author's input). Post must-fix comments first.
- Put the problem first, then why it matters, then the fix. For small fixes include a code snippet.
- Anchor line comments to the exact lines with `--line`/`--end-line`. Use `file-comment` for concerns about a whole file.
- Comment once on a repeated pattern and mention the other places.
- Add a `general-comment` (without a severity tag) when there are no findings ("No issues found."), when there are three or more findings, or when the diff is large. Keep it to a short verdict and the main themes.

### 5. Hand over

Run `revu open <ref>` to open the browser, then report the counts, for example:

> Review done: 1 must-fix, 2 suggestions. They're in the browser. Run **/revu-resolve** to work through them.
