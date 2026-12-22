import { ChevronDown, ChevronUp, Columns2, GitBranch, Keyboard, Monitor, Moon, PanelLeft, Rows2, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SessionState, TargetSuggestion } from '../../../src/shared/types.ts';
import { api } from '../lib/api.ts';
import type { ViewMode } from './DiffTable.tsx';
import { IconButton } from './ui.tsx';

export type ThemePreference = 'system' | 'light' | 'dark';

interface TopBarProps {
  session: SessionState | null;
  target: string;
  viewMode: ViewMode;
  theme: ThemePreference;
  sidebarOpen: boolean;
  openThreads: number;
  threadPosition: number;
  onTargetChange: (target: string) => void;
  onViewModeChange: (mode: ViewMode) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onToggleSidebar: () => void;
  onShowShortcuts: () => void;
  onPreviousThread: () => void;
  onNextThread: () => void;
}

export function TopBar(props: TopBarProps) {
  const { session, viewMode, theme, openThreads } = props;
  const additions = session?.files.reduce((sum, file) => sum + file.additions, 0) ?? 0;
  const deletions = session?.files.reduce((sum, file) => sum + file.deletions, 0) ?? 0;
  const ThemeIcon = theme === 'system' ? Monitor : theme === 'light' ? Sun : Moon;
  const nextTheme: ThemePreference = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';

  return (
    <header className="sticky top-0 z-30 flex h-[var(--topbar-h)] items-center gap-3 border-b border-line bg-surface/95 px-3 backdrop-blur-md">
      <IconButton label="Toggle sidebar" active={props.sidebarOpen} onClick={props.onToggleSidebar}>
        <PanelLeft className="size-4" />
      </IconButton>
      <div className="flex items-center gap-2">
        <img src="/favicon.svg" alt="" className="size-6" />
        <span className="text-[14px] font-semibold tracking-tight">revu</span>
      </div>
      {session && (
        <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-fg-muted">
          <span className="text-fg-subtle">/</span>
          <span className="truncate font-medium text-fg">{session.repo.name}</span>
          {session.repo.branch && (
            <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11.5px]">
              <GitBranch className="size-3" />
              {session.repo.branch}
            </span>
          )}
        </div>
      )}
      <TargetPicker {...props} />
      <div className="ml-auto flex items-center gap-3">
        {session && (
          <span className="hidden items-center gap-2 font-mono text-[12px] md:flex">
            <span className="text-fg-muted">{session.files.length} files</span>
            <span className="text-added">+{additions.toLocaleString()}</span>
            <span className="text-deleted">−{deletions.toLocaleString()}</span>
          </span>
        )}
        {openThreads > 0 && (
          <div className="inline-flex h-7 items-center rounded-full bg-accent-soft text-[12px] font-medium text-accent">
            <button type="button" onClick={props.onPreviousThread} title="Previous open comment (p)" aria-label="Previous open comment" className="flex h-full items-center rounded-l-full pr-1 pl-2 hover:bg-accent/15">
              <ChevronUp className="size-3.5" />
            </button>
            <button type="button" onClick={props.onNextThread} title="Next open comment (n)" className="h-full px-1 tabular-nums hover:underline">
              {props.threadPosition > 0 ? `${props.threadPosition} / ${openThreads}` : openThreads} open {openThreads === 1 ? 'comment' : 'comments'}
            </button>
            <button type="button" onClick={props.onNextThread} title="Next open comment (n)" aria-label="Next open comment" className="flex h-full items-center rounded-r-full pr-2 pl-1 hover:bg-accent/15">
              <ChevronDown className="size-3.5" />
            </button>
          </div>
        )}
        <div className="flex rounded-lg border border-line bg-surface-2 p-0.5">
          <SegmentButton active={viewMode === 'split'} label="Split view (s)" onClick={() => props.onViewModeChange('split')}>
            <Columns2 className="size-3.5" />
          </SegmentButton>
          <SegmentButton active={viewMode === 'unified'} label="Unified view (u)" onClick={() => props.onViewModeChange('unified')}>
            <Rows2 className="size-3.5" />
          </SegmentButton>
        </div>
        <IconButton label={`Theme: ${theme} (t)`} onClick={() => props.onThemeChange(nextTheme)}>
          <ThemeIcon className="size-4" />
        </IconButton>
        <IconButton label="Keyboard shortcuts (?)" onClick={props.onShowShortcuts}>
          <Keyboard className="size-4" />
        </IconButton>
      </div>
    </header>
  );
}

function SegmentButton({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`inline-flex h-6 w-7 items-center justify-center rounded-md transition-colors ${active ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'}`}
    >
      {children}
    </button>
  );
}

function TargetPicker({ session, target, onTargetChange }: TopBarProps) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<TargetSuggestion[]>([]);
  const [custom, setCustom] = useState('');
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    void api.targets(target).then(setSuggestions);
    const onClick = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [open, target]);

  function choose(key: string) {
    setOpen(false);
    setCustom('');
    onTargetChange(key);
  }

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title={session?.target.description}
        className="inline-flex h-7 max-w-[340px] items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[12.5px] font-medium shadow-xs hover:bg-surface-2"
      >
        <span className="truncate">{session?.target.label ?? target}</span>
        <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
      </button>
      {open && (
        <div className="absolute top-9 left-0 z-40 w-80 rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (custom.trim()) choose(custom.trim());
            }}
          >
            <input
              autoFocus
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              placeholder="Any ref or range, e.g. main..feature"
              className="mb-1 h-8 w-full rounded-md border border-line bg-surface-2 px-2.5 font-mono text-[12px] outline-none placeholder:font-sans placeholder:text-fg-subtle focus:border-accent/60"
            />
          </form>
          <div className="scrollbar-thin max-h-80 overflow-y-auto">
            {suggestions.map((suggestion) => (
              <button
                key={suggestion.key}
                type="button"
                onClick={() => choose(suggestion.key)}
                className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[12.5px] hover:bg-surface-2 ${
                  suggestion.key === target ? 'text-accent' : 'text-fg'
                }`}
              >
                <span className="truncate">{suggestion.label}</span>
                <span className="shrink-0 font-mono text-[11px] text-fg-subtle">{suggestion.key}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
