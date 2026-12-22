---
name: revu-tour
description: Build a guided revu tour that explains code step by step, with code excerpts (showing the diff where code changed), explanations under each excerpt, and Mermaid diagrams
user-invocable: true
---

# revu-tour

A revu tour is a walkthrough the user reads in the browser. Each code step shows an excerpt of a file with the focus lines highlighted and your explanation directly below it. If the excerpt overlaps changes in the tour's target (uncommitted changes by default), it renders as a diff, so the reader sees what changed. Note steps carry only text and diagrams.

## Arguments

- `question` (required): what the tour should explain, e.g. `how does billing work?`, `walk me through this branch`, `the request lifecycle`.
- `ref` (optional): what to diff against, e.g. `main` to show everything changed on the branch. Defaults to uncommitted changes.

## Commands

```
revu agent [--target <ref>] tour create --title "<3-6 words>" --body-file <file>   # prints id, add --json for JSON
revu agent tour step <id> --file <path> --line <n> --end-line <n> --title "<title>" --body-file <file>
revu agent tour note <id> --title "<title>" --body-file <file>
revu agent tour done <id>                                                          # prints the URL
revu agent tour update <id> <step-number> [--title …] [--body …|--body-file …] [--file … --line … --end-line …]
revu agent tour comments <id> [--status open] [--json]     # comments the user left on steps
revu agent tour reply <id> <thread-id> --body "<text>"
revu agent tour resolve <id> <thread-id> [--summary "<answer or what changed>"]
revu agent tour dismiss <id> <thread-id> [--reason "<text>"]
revu agent tour comment <id> --step <number|intro> --body "<text>"
revu agent tour list | delete <id>
```

- `--body "<text>"`, `--body-file <path>` or `--body -` (stdin) set the markdown body. Prefer a heredoc with stdin so backticks and quotes survive: `revu agent tour step … --body - <<'EOF' … EOF`.
- `--target` only matters for `create`; steps inherit the tour's target. Line numbers refer to the file as it exists in that target (the working tree for uncommitted changes and `<ref>` comparisons).
- Line ranges are validated; out-of-range steps fail with the file's length.

## Markdown features

- **Diagrams**: fenced `mermaid` blocks render as diagrams (flowchart, sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram). Keep them small (≤ 12 nodes) and use them where a picture is clearer than prose: the overview, multi-component flows, state machines.
- **Links to code**: `` [`symbol`](goto:path/to/file.ts:12-30) `` renders as a chip. Clicking it jumps to the tour step that covers that location, or opens the file in the editor. Only link locations you've verified.
- Tables, lists, code blocks, bold, and inline code all work. Don't use headings inside step bodies; the step title is the heading.

## Steps

### 1. Prepare

1. Run `which revu`. If it is missing, tell the user to run `pnpm install && pnpm build && npm link` in `~/Documents/sources/revu` and stop.
2. Run `revu list --json`. If no entry's `repoRoot` matches this repo, start a server with the Bash tool and `run_in_background: true`: `revu --no-open`.

### 2. Decide the shape

| Kind | Asked as | Steps |
|---|---|---|
| Focused | "how does X validate input?" | 3–6 |
| Feature | "how does billing work?" | 6–10 |
| System | "how is this app put together?" | 8–15 |
| Change walkthrough | "walk me through this branch/diff" | one per meaningful change, using `--target <base>` |

If the question is too broad for that size, narrow it and say in the intro what is left out.

### 3. Research before writing

- Read the code for real, following the path from where input enters (route, CLI command, job, event handler) to the outcome (response, write, render).
- For change walkthroughs, read `git diff <base>...HEAD` plus uncommitted changes, and the commit messages, which often explain *why*.
- Note config, flags, or environment variables that change the behaviour.
- Pick the locations that tell the story and re-read each exact line range before using it.

### 4. Write the tour

1. **Create** the tour with an intro body: what the feature is, the main parts and how they connect (a Mermaid overview fits here), the key ideas the reader needs, and any configuration the tour assumes.
2. **Add steps in execution order**, not file order. Introduce helpers, schemas and config at the moment the flow first uses them, not upfront.
   - Range: the smallest range that shows the idea (often 5–40 lines). The excerpt shows a few lines of context automatically, and the reader can expand it.
   - Title: a short chapter name.
   - Body (≈100–250 words): one sentence linking to the previous step, then what the code does and *why* it's built this way, then a closing pointer (a gotcha, an edge case, or where you'd change things). Don't restate what the code visibly says.
   - When the excerpt shows changes, explain what changed and why it matters.
   - Cover a pattern repeated across many files once, and link the other places with `goto:` chips.
3. Use a **note step** for an architecture diagram, a comparison table, or a section break between threads of the story.
4. End with a **note step titled "Putting it together"**: the mental model in 2–3 sentences, the key design decisions, where to start when extending it, and related areas. For change walkthroughs, add "Things to raise in review": risky assumptions, missing tests, surprising behaviour.
5. Finish with `revu agent tour done <id>`. While you are still writing, the user can already watch steps appear live.

### 5. Hand over

Open the URL printed by `tour done` (or run `revu open --tour <id>`) and tell the user the tour is ready. Mention the **Focus** mode (one step at a time, ←/→) and the **Document** mode (everything on one page, j/k), and that they can comment on any step (`c`) and ask you to answer.

## Answering comments on a tour

When the user says they left comments on a tour (or asks you to "answer the tour comments"):

1. Find the tour (`revu agent tour list` shows open comment counts) and load `revu agent tour comments <id> --status open --json`. Each thread has `stepNumber` (0 = intro), `stepTitle`, `stepFile`, `stepLines` and the `comments`.
2. For each thread, re-read the code around that step, then:
   - **Question**: answer it with `tour resolve <id> <thread-id> --summary "<answer>"`. Use markdown, `goto:` links and Mermaid diagrams where they help.
   - **The step is unclear, wrong or missing something**: fix the step with `tour update` (new body, title or range; add a step with `tour step`/`tour note` if needed), then resolve with a summary of what changed. Steps added later appear at the end; mention that in the summary.
   - **Needs the user's input**: `tour reply` with your question and leave the thread open.
3. Tell the user what you answered or changed; the browser updates live.
