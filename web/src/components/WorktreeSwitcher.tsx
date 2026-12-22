import { Bot, Check, ChevronDown, GitBranch, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WorktreeInfo } from '../../../src/shared/agent.ts';
import { api } from '../lib/api.ts';

interface WorktreeSwitcherProps {
  repoName: string;
  branch: string | null;
}

export function WorktreeSwitcher({ repoName, branch }: WorktreeSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [worktrees, setWorktrees] = useState<WorktreeInfo[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void api.worktrees().then(setWorktrees, (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)));
    const onClick = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [open]);

  async function switchTo(worktree: WorktreeInfo) {
    if (worktree.current) {
      setOpen(false);
      return;
    }
    setOpening(worktree.path);
    setError(null);
    try {
      const { url } = await api.openWorktree(worktree.path);
      if (url) window.location.href = url;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setOpening(null);
    }
  }

  return (
    <div ref={container} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title="Switch worktree"
        className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[12.5px] text-fg-muted hover:bg-surface-2"
      >
        <span className="truncate font-medium text-fg">{repoName}</span>
        {branch && (
          <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px]">
            <GitBranch className="size-3 shrink-0" />
            <span className="truncate">{branch}</span>
          </span>
        )}
        <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
      </button>
      {open && (
        <div className="absolute top-9 left-0 z-40 w-[440px] rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          <p className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-fg-subtle uppercase">Worktrees</p>
          {error && <p className="px-2.5 py-2 text-[12px] text-deleted">{error}</p>}
          {!worktrees && !error && <p className="px-2.5 py-3 text-center text-[12px] text-fg-subtle">Loading…</p>}
          <div className="scrollbar-thin max-h-96 overflow-y-auto">
            {worktrees?.map((worktree) => (
              <button
                key={worktree.path}
                type="button"
                disabled={opening !== null}
                onClick={() => void switchTo(worktree)}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-surface-2 ${worktree.current ? 'bg-accent-soft' : ''}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-fg">{worktree.path.split('/').pop()}</span>
                  <span className="block truncate font-mono text-[11px] text-fg-subtle">{worktree.branch ?? `detached ${worktree.head}`}</span>
                </span>
                {worktree.agents > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
                    <Bot className="size-3" /> {worktree.agents}
                  </span>
                )}
                {worktree.revuUrl && !worktree.current && <span className="shrink-0 rounded-full bg-ok-soft px-1.5 py-0.5 text-[11px] font-medium text-ok">open</span>}
                {opening === worktree.path ? (
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-fg-muted" />
                ) : worktree.current ? (
                  <Check className="size-3.5 shrink-0 text-accent" />
                ) : null}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
