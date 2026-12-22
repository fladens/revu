---
name: revu-review
description: Review current diff and leave comments using revu agent commands
user-invocable: true
---

# Revu Review Skill

You are reviewing a diff and leaving inline comments using the `revu agent` CLI.

## Arguments

- `ref` (optional): Git ref to review (e.g. `main..feature`, `HEAD~3`). Defaults to working tree changes. When both `ref` and `focus` are provided, use both (e.g. `/revu-review main..feature security`).
- `focus` (optional): Focus the review on a specific area. One of: `security`, `performance`, `naming`, `errors`, `types`, `logic`. If omitted, review everything.

## CLI Reference

```
revu agent diff
revu agent list [--status open|resolved|dismissed] [--json]
revu agent comment --file <path> --line <n> [--end-line <n>] [--side new|old] --body "<text>"
revu agent file-comment --file <path> --body "<text>"
revu agent general-comment --body "<text>"
revu agent resolve <id> [--summary "<text>"]
revu agent dismiss <id> [--reason "<text>"]
revu agent reply <id> --body "<text>"
```

- `--file`, `--line`, `--body` are required for `comment`
- `--end-line` defaults to `--line` (single-line comment)
- `--side` defaults to `new`
- `file-comment` creates a comment on a whole file (not tied to a line)
- `general-comment` creates a diff-level comment not tied to any file or line
- All agent commands accept `--target <ref>` to override the diff target (defaults to the one open in the browser)
- `<id>` accepts full UUID or 8-char prefix

## Prerequisites

1. Check that `revu` is available: run `which revu`. If not found, tell the user to run `pnpm install && pnpm build && npm link` in `~/Documents/sources/revu`.

## Instructions

### Step 1: Point revu at the correct ref (without opening the browser)

One revu server per repo serves every diff target; the "current" target is the one last opened in the browser or CLI.

1. Run `revu <ref> --no-open` (or `revu --no-open` for uncommitted changes) with the Bash tool using `run_in_background: true`. If an instance is already running for this repo, this just switches its current target and exits; otherwise it starts the server.
2. Wait 2 seconds, then run `revu list --json` and confirm the entry whose `repoRoot` matches this repo has the expected `ref` (`"work"` for uncommitted changes).
3. To be safe, pass `--target <ref>` to every `revu agent` command in this review (omit it for uncommitted changes).

### Step 2: Review the diff

1. **Get the unified diff** directly from revu — this handles merge-base resolution, untracked files, and all ref types automatically:
   ```
   revu agent diff
   ```
   This outputs the full unified diff for the current session. Line numbers are in the `@@` hunk headers.
2. Find and read all relevant CLAUDE.md files — the root CLAUDE.md and any CLAUDE.md files in directories containing modified files. These define project-specific rules that the diff must follow.

#### Assess the change size and adapt your strategy

3. **Gauge the diff size** and plan your approach. Every file gets a thorough review regardless of diff size — the difference is how you organize the work:
   - **Small** (under ~100 changed lines, 1-3 files): Straightforward — review each file in order.
   - **Medium** (100-500 changed lines, 3-10 files): Group files by area (e.g. backend, frontend, tests, config). Review core logic files first so you understand intent before reviewing the ripple effects.
   - **Large** (500+ changed lines or 10+ files): Group files by area. Start with core logic, then review every remaining file. For mechanically repetitive changes (e.g. the same rename applied to 20 files), verify the pattern is correct on the first few instances, then check every remaining instance for deviations from the pattern — don't skip any, but you can check them faster once the pattern is established.

   No matter the size, **read and review every changed file**. Do not skip or spot-check files.

#### Understand the change before reviewing it

4. **Summarize the change first.** Before looking for problems, build a mental model of the diff:
   - What is this change trying to accomplish? (new feature, bug fix, refactor, config change)
   - Which files are structural changes vs. the core logic change?
   - What is the author's intent? Read commit messages (`git log --oneline <args>`) and any linked issues or PR descriptions for context.
   - What are the key decisions the author made, and what constraints were they working within?

   Understanding intent helps you distinguish intentional behavior from real bugs.

5. For each changed file (adjusted by size strategy above), read the **entire file** (not just the diff hunks) to understand the full context.
6. **Cross-reference callers and dependents.** For any changed function signature, renamed export, modified return type, or altered behavior: grep for usages across the codebase. A function that looks correct in isolation can break every caller. Check:
   - Who calls this function? Will they handle the new return value / error / null case?
   - Who imports this module? Will the changed export name resolve?
   - Does this type change propagate correctly to consumers?
7. Analyze the code changes using the techniques below. If a `focus` argument was provided, concentrate on that area. Otherwise, apply all analysis passes and the signal threshold.

#### How to analyze

The diff tells you *what* changed; the surrounding code tells you whether the change is *correct*. Apply these analysis passes:

**Data flow analysis** — Trace values through the changed code. Where does each variable come from? Where does it go? Check:
- Can a value be null/undefined where the changed code assumes it isn't?
- Does the changed code handle all branches of an upstream conditional?
- If a function's return type changed, do all callers handle the new shape?
- Are there narrowing checks (e.g. `if (x)`) that the diff accidentally moved outside of?

**State and lifecycle analysis** — For stateful code (React state, database transactions, streams, event listeners):
- Does the change create a state that can't be reached or can't be exited?
- Are resources (listeners, subscriptions, file handles) still cleaned up on all paths?
- Can concurrent access corrupt shared state?
- Does the ordering of operations still satisfy invariants (e.g. init before use)?

**Contract analysis** — Check the changed code against the contracts it must satisfy:
- Does the function still satisfy what its callers expect? (Read the callers, don't guess.)
- If it implements an interface or overrides a base method, does it still conform?
- Are pre-conditions and post-conditions preserved?
- For API endpoints: does the response shape match what clients send/expect?

**Boundary analysis** — For code at system boundaries (user input, network, file I/O, IPC):
- Is user-controlled input validated before use?
- Can malformed external data crash the process or corrupt state?
- Are there injection vectors (SQL, shell, XSS, path traversal)?

**Edge case analysis** — Only for cases that *will* happen in practice, not theoretical ones:
- Empty arrays/strings, zero, negative numbers — does the code handle them?
- Off-by-one in loops, slices, or index arithmetic
- Integer overflow, division by zero where the divisor comes from input

#### Completeness check

After analyzing the code for correctness, check whether the change is **complete** — not just correct, but finished:

**Test coverage:**
- If the diff adds new behavior (a new function, endpoint, UI flow, branch), are there tests covering it? If not, flag it as a `[suggestion]`.
- If the diff fixes a bug, is there a test that would have caught the bug? Regression tests prevent re-introduction.
- If the diff modifies existing behavior, are existing tests updated to match? Stale tests that still pass are worse than no tests — they give false confidence.
- If the diff includes tests, review them for quality:
  - Do they test the **right thing**? (behavior, not implementation details)
  - Do they cover **edge cases** the code handles? (empty input, error paths, boundary values)
  - Are they **isolated**? (no hidden dependencies on test ordering or global state)
  - Could they pass even if the code were broken? (tautological assertions, mocked-away logic)

**Missing pieces:**
- Schema change without a migration?
- New environment variable without documentation or defaults?
- New dependency without lockfile update?
- Changed API response without client-side update?
- New error type without handling at the call site?
- Removed feature without cleanup of related code (dead imports, unused config, orphaned tests)?

Only flag missing pieces that are **clearly needed** for this change to work correctly. Don't flag aspirational improvements.

#### What to flag

Flag real problems that would affect correctness, security, or reliability:
- Code that will fail to compile, parse, or run (syntax errors, type errors, missing imports, unresolved references)
- Logic errors that will produce wrong results (clear bugs, off-by-one errors, broken conditions)
- Security vulnerabilities in changed code (injection, XSS, auth bypass, data exposure)
- Race conditions or data loss risks you can demonstrate with a concrete scenario
- CLAUDE.md violations where you can quote the exact rule being broken
- Broken contracts — a changed function that no longer satisfies what its callers expect
- Missing tests for new or changed behavior (as `[suggestion]`, not `[must-fix]`, unless the project's CLAUDE.md requires tests)
- Incomplete changes — migrations, config, client-side updates that are clearly needed for this change to work

Skip style concerns, linter-catchable issues, and pre-existing problems in unchanged code. Focus on the diff, not the whole file.

#### Validate before commenting

For each finding, verify it's real before posting:
- Re-read the surrounding code — many apparent bugs disappear in full context
- For "missing import" or "undefined variable" claims, grep to confirm
- For broken callers, read the actual call sites
- For CLAUDE.md violations, confirm the rule is scoped to this file
- For missing tests, check that there isn't already a test in a different file that covers this path

If a repeated pattern appears across files, comment on the first occurrence and mention the pattern in the general summary instead of duplicating comments.

### Step 3: Leave comments

1. **Order comments by severity.** Post all `[must-fix]` comments first, then `[suggestion]`, then `[question]`. Within each severity, follow file order. This ensures the most important issues are seen first if the author skims.

2. Categorize each finding with a severity prefix in the comment body:
   - `[must-fix]` — Bugs, security issues, data loss risks. Code that will break or produce wrong results.
   - `[suggestion]` — Concrete improvements with a clear reason. Not style preferences — real improvements. This includes missing tests, incomplete changes, and better approaches.
   - `[question]` — Something unclear that needs clarification from the author.

3. For each finding, leave an inline comment using:
   ```
   revu agent comment --file <path> --line <n> [--end-line <n>] [--side new] --body "<comment>"
   ```
   - Use `--side new` (default) for comments on added/modified code
   - Use `--side old` for comments on removed code
   - Use `--end-line` when the issue spans multiple lines
   - **Lead with the problem**, not background. Be specific and actionable.
   - For small, self-contained fixes, include a code suggestion showing the fix
   - For larger fixes (structural changes, multi-location), describe the issue and suggested approach without a full code block
   - If flagging a CLAUDE.md violation, quote the exact rule being broken
4. For a concern about a whole file (e.g. the file should not exist, be split, or moved), use `revu agent file-comment --file <path> --body "<comment>"` instead of attaching it to an arbitrary line.
5. After leaving all inline comments, decide whether a general comment is needed:
   - **No findings → leave a general comment:** "No issues found. Checked for bugs and CLAUDE.md compliance."
   - **1-2 findings → skip the general comment** unless there's a cross-cutting concern the inline comments don't cover.
   - **3+ findings → leave a general comment** summarizing the themes.
   - **Large diffs → always leave a general comment** noting the scope of the review and grouping findings by area.
   - **Do not use severity prefixes in the general comment** — prefixes are only for inline findings.
   - Lead with the verdict, be direct and concise — no compliments, no filler, no narrating what the code does.
   ```
   revu agent general-comment --body "<overall review summary>"
   ```

### Step 4: Open the browser

1. Open the browser now that comments are ready:
   ```
   revu open <ref>
   ```
   Pass the ref argument if one was provided (e.g. `revu open HEAD~3`). Omit it to open the current target.
2. Tell the user the review is ready and they can check the browser. Example:

   > Review complete — check your browser.
   >
   > Found: 2 must-fix, 1 suggestion
   >
   > When you're ready, run **/revu-resolve** to fix them.
