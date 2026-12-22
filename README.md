# revu

Local GitHub-style diff review in the browser, for you and your coding agents.

- Line, range, file and general comments with replies, resolve/dismiss, markdown
- GitHub-style **Viewed**: stored per diff with a hash of each file's changes, so a file stays viewed across reloads and flips to "Changed since viewed" as soon as its diff changes
- No virtualized scrolling: everything is rendered at its real height, live refreshes keep your scroll position, and collapsing a viewed file keeps its header in place
- Split/unified view, word-level highlights, syntax highlighting (Shiki), light/dark/system theme
- Live updates when the working tree or the comments change (agents write via the CLI)
- Guided **tours**: steps with code excerpts (rendered as a diff where the code changed), the explanation below each excerpt, Mermaid diagrams and `goto:` links. Read them as a document or one step at a time in focus mode

## Install

```sh
pnpm install
pnpm build
npm link          # puts `revu` on your PATH
```

## Usage

```sh
revu                      # uncommitted changes (incl. untracked files)
revu main                 # everything since the merge base with main (incl. uncommitted)
revu HEAD~1               # last commit + uncommitted
revu main..feature        # two refs
revu main...feature       # feature vs merge base with main
revu staged | unstaged
revu --unified --no-open --port 5491
revu open [ref] | list [--json] | kill
```

One server runs per repository and serves every target. Switch targets from the picker in the top bar.

## Agent CLI

```sh
revu agent diff
revu agent list [--status open|resolved|dismissed] [--json]
revu agent comment --file <path> --line <n> [--end-line <n>] [--side new|old] --body "<text>"
revu agent file-comment --file <path> --body "<text>"
revu agent general-comment --body "<text>"
revu agent reply <id> --body "<text>"
revu agent resolve <id> [--summary "<text>"]
revu agent dismiss <id> [--reason "<text>"]
```

Tours:

```sh
revu agent [--target <ref>] tour create --title "<title>" --body-file intro.md
revu agent tour step <id> --file <path> --line <n> --end-line <n> --title "<title>" --body - < step.md
revu agent tour note <id> --title "<title>" --body "<markdown>"
revu agent tour done <id>         # prints the URL
revu agent tour list | delete <id>
revu open --tour <id>
```

Bodies are markdown: fenced `mermaid` blocks render as diagrams and `` [`name`](goto:src/file.ts:10-20) `` links jump to the step covering that code.

Agent commands work on the target last opened in the browser or CLI. Override it with `revu agent --target <ref> …`. Thread IDs accept 8-character prefixes. Agent skills (`revu-diff`, `revu-review`, `revu-resolve`, `revu-tour`) live in `skills/`.

## Data

Everything lives in `~/.revu` (override with `REVU_HOME`):

- `repos/<repo>-<hash>/<target>.json`: threads and viewed state for one repo and diff target
- `repos/<repo>-<hash>/tours/<id>.json`: tours
- `instances/<repo>-<hash>.json`: the running server for a repo

## Shortcuts

`j`/`k` files · `n`/`p` open comments · `r` viewed · `x` collapse · `Shift+X` collapse all · `s`/`u` split/unified · `t` theme · `b` sidebar · `/` filter · `?` help

`REVU_EDITOR` selects the editor used by "Open in editor" (default `code`, called as `<editor> -g file:line`).

## Development

```sh
revu --no-open        # API on :5491
pnpm dev:web          # Vite on :5173 with /api proxied to :5491
pnpm typecheck && pnpm test
```

## License

MIT
