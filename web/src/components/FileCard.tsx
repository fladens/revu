import { Check, ChevronRight, Copy, ExternalLink, FoldVertical, Loader2, MessageSquarePlus, UnfoldVertical } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import type { DiffFile, Side, Thread, ViewedState } from '../../../src/shared/types.ts';
import { useReview } from '../context.ts';
import { fileDomId, isGenerated, isOutdated, threadLocation } from '../lib/format.ts';
import { cachedTokens, highlightFile, type FileTokens } from '../lib/highlight.ts';
import { totalLines } from '../lib/rows.ts';
import { Composer } from './Composer.tsx';
import { DiffTable, threadKey, type LineSelection, type ViewMode } from './DiffTable.tsx';
import { ThreadView } from './ThreadView.tsx';
import { IconButton } from './ui.tsx';

const LARGE_DIFF_LINES = 1500;

interface FileCardProps {
  file: DiffFile;
  viewed: ViewedState | undefined;
  collapsed: boolean;
  viewMode: ViewMode;
  threads: Thread[];
}

export const FileCard = memo(function FileCard({ file, viewed, collapsed, viewMode, threads }: FileCardProps) {
  const { actions } = useReview();
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [full, setFull] = useState<{ hash: string; file: DiffFile } | null>(null);
  const [wantFull, setWantFull] = useState(false);
  const [loadingFull, setLoadingFull] = useState(false);
  const [forceLoad, setForceLoad] = useState(false);
  const [tokens, setTokens] = useState<FileTokens | null>(null);
  const [selection, setSelection] = useState<LineSelection | null>(null);
  const [composing, setComposing] = useState(false);
  const [fileComposer, setFileComposer] = useState(false);
  const [copied, setCopied] = useState(false);
  const drag = useRef<{ side: Side; anchor: number } | null>(null);

  const display = wantFull && full?.hash === file.hash ? full.file : file;
  const effectiveViewMode: ViewMode = file.status === 'added' || file.status === 'deleted' ? 'unified' : viewMode;
  const isFull = display !== file;
  const lineCount = totalLines(file);
  const hiddenAsLarge = !forceLoad && (lineCount > LARGE_DIFF_LINES || isGenerated(file.path));

  useEffect(() => {
    const element = root.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setVisible(true), { rootMargin: '1200px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || collapsed || hiddenAsLarge) return;
    const cached = cachedTokens(display);
    if (cached) {
      setTokens(cached);
      return;
    }
    let cancelled = false;
    void highlightFile(display).then((result) => !cancelled && setTokens(result));
    return () => {
      cancelled = true;
    };
  }, [visible, collapsed, hiddenAsLarge, display]);

  useEffect(() => {
    if (!wantFull || full?.hash === file.hash) return;
    let cancelled = false;
    setLoadingFull(true);
    actions
      .loadFullFile(file)
      .then((result) => !cancelled && result && setFull({ hash: file.hash, file: result }))
      .finally(() => !cancelled && setLoadingFull(false));
    return () => {
      cancelled = true;
    };
  }, [wantFull, file, full, actions]);

  useEffect(() => {
    if (!drag.current) return;
    const onUp = () => {
      drag.current = null;
      setComposing(true);
    };
    window.addEventListener('mouseup', onUp, { once: true });
    return () => window.removeEventListener('mouseup', onUp);
  });

  const fileThreads = threads.filter((thread) => thread.kind === 'file');
  const lineThreads = threads.filter((thread) => thread.kind === 'line');
  const visibleLines = new Set<string>();
  for (const hunk of display.hunks) {
    for (const line of hunk.lines) {
      if (line.oldNo !== null) visibleLines.add(threadKey('old', line.oldNo));
      if (line.newNo !== null) visibleLines.add(threadKey('new', line.newNo));
    }
  }
  const threadsAt = new Map<string, Thread[]>();
  const outside: Thread[] = [];
  for (const thread of lineThreads) {
    const key = threadKey(thread.side ?? 'new', thread.endLine ?? 0);
    if (!visibleLines.has(key) || hiddenAsLarge) {
      outside.push(thread);
      continue;
    }
    threadsAt.set(key, [...(threadsAt.get(key) ?? []), thread]);
  }

  function clearSelection() {
    setSelection(null);
    setComposing(false);
  }

  const composer =
    selection && composing ? (
      <div className="max-w-4xl font-sans">
        <Composer
          placeholder={`Comment on ${selection.start === selection.end ? `line ${selection.start}` : `lines ${selection.start}–${selection.end}`}`}
          onCancel={clearSelection}
          onSubmit={async (body) => {
            await actions.createThread({ kind: 'line', filePath: file.path, side: selection.side, startLine: selection.start, endLine: selection.end, body });
            clearSelection();
          }}
        />
      </div>
    ) : null;

  const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/') + 1) : '';
  const name = file.path.slice(dir.length);
  const openCount = threads.filter((thread) => thread.status === 'open').length;

  return (
    <section ref={root} id={fileDomId(file.path)} data-path={file.path} className="rounded-xl border border-line bg-surface shadow-xs">
      <header
        className={`sticky top-[var(--topbar-h)] z-10 flex h-11 items-center gap-2 border-line bg-surface/95 pr-2 pl-1.5 backdrop-blur ${collapsed ? 'rounded-xl' : 'rounded-t-xl border-b'}`}
      >
        <IconButton label={collapsed ? 'Expand' : 'Collapse'} onClick={() => actions.toggleCollapsed(file.path)}>
          <ChevronRight className={`size-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
        </IconButton>
        <StatusBadge file={file} />
        <button
          type="button"
          onClick={() => actions.toggleCollapsed(file.path)}
          className="min-w-0 truncate text-left font-mono text-[12.5px]"
          title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
        >
          {file.oldPath && <span className="text-fg-subtle">{file.oldPath} → </span>}
          <span className="text-fg-muted">{dir}</span>
          <span className="font-semibold text-fg">{name}</span>
        </button>
        <IconButton
          label="Copy path"
          className="size-6"
          onClick={() => {
            void navigator.clipboard.writeText(file.path);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
        </IconButton>
        <ChangeStats additions={file.additions} deletions={file.deletions} />
        {viewed === 'changed' && <span className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-[11.5px] font-medium text-warn">Changed since viewed</span>}
        {openCount > 0 && collapsed && (
          <button
            type="button"
            onClick={() => actions.revealFileThreads(file.path)}
            className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-accent hover:brightness-110"
          >
            {openCount} open
          </button>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <IconButton label="Comment on file" onClick={() => setFileComposer(true)}>
            <MessageSquarePlus className="size-4" />
          </IconButton>
          {!file.isBinary && file.status !== 'added' && file.status !== 'deleted' && (
            <IconButton label={isFull ? 'Show changes only' : 'Expand full file'} active={isFull} onClick={() => setWantFull((value) => !value)}>
              {loadingFull ? <Loader2 className="size-4 animate-spin" /> : isFull ? <FoldVertical className="size-4" /> : <UnfoldVertical className="size-4" />}
            </IconButton>
          )}
          {file.status !== 'deleted' && (
            <IconButton label="Open in editor" onClick={() => actions.openInEditor(file.path, firstChangedLine(file))}>
              <ExternalLink className="size-4" />
            </IconButton>
          )}
          <ViewedToggle checked={viewed === 'viewed'} onChange={() => actions.toggleViewed(file)} />
        </div>
      </header>

      {!collapsed && (
        <div className="overflow-clip rounded-b-xl">
          {(fileThreads.length > 0 || fileComposer || outside.length > 0) && (
            <div className="space-y-2 border-b border-line bg-surface-2/40 p-3">
              {fileThreads.map((thread) => (
                <div key={thread.id} className="max-w-4xl">
                  <ThreadView thread={thread} label="File comment" />
                </div>
              ))}
              {outside.map((thread) => (
                <div key={thread.id} className="max-w-4xl">
                  <ThreadView thread={thread} label={`${threadLocation(thread)} · not shown in diff`} outdated={isOutdated(thread, file)} />
                </div>
              ))}
              {fileComposer && (
                <div className="max-w-4xl">
                  <Composer
                    placeholder={`Comment on ${name}`}
                    onCancel={() => setFileComposer(false)}
                    onSubmit={async (body) => {
                      await actions.createThread({ kind: 'file', filePath: file.path, body });
                      setFileComposer(false);
                    }}
                  />
                </div>
              )}
            </div>
          )}
          {file.isBinary ? (
            <Notice>Binary file not shown</Notice>
          ) : hiddenAsLarge ? (
            <Notice>
              {isGenerated(file.path) ? 'Generated file' : `Large diff (${lineCount.toLocaleString()} lines)`} hidden ·{' '}
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => setForceLoad(true)}>
                Load diff
              </button>
            </Notice>
          ) : display.hunks.length === 0 ? (
            <Notice>{file.status === 'renamed' ? 'File renamed without changes' : file.oldMode !== file.newMode ? `Mode changed ${file.oldMode ?? ''} → ${file.newMode ?? ''}` : 'Empty file'}</Notice>
          ) : (
            <DiffTable
              file={display}
              viewMode={effectiveViewMode}
              tokens={tokens && cachedTokens(display) === tokens ? tokens : null}
              threadsAt={threadsAt}
              renderThread={(thread) => <ThreadView thread={thread} outdated={isOutdated(thread, file)} />}
              selection={selection}
              composer={composer}
              isFull={isFull}
              onExpand={() => setWantFull(true)}
              onGutterDown={(side, line, extend) => {
                if (extend && selection && selection.side === side) {
                  setSelection({ side, start: Math.min(selection.start, line), end: Math.max(selection.end, line) });
                  setComposing(true);
                  return;
                }
                drag.current = { side, anchor: line };
                setSelection({ side, start: line, end: line });
                setComposing(false);
              }}
              onGutterEnter={(side, line) => {
                const current = drag.current;
                if (!current || current.side !== side) return;
                setSelection({ side, start: Math.min(current.anchor, line), end: Math.max(current.anchor, line) });
              }}
            />
          )}
        </div>
      )}
    </section>
  );
});

function firstChangedLine(file: DiffFile): number | undefined {
  for (const hunk of file.hunks) for (const line of hunk.lines) if (line.type === 'add' && line.newNo) return line.newNo;
  return file.hunks[0]?.newStart;
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-6 text-center text-[13px] text-fg-muted">{children}</div>;
}

const STATUS: Record<DiffFile['status'], { label: string; className: string }> = {
  added: { label: 'A', className: 'bg-added/12 text-added' },
  deleted: { label: 'D', className: 'bg-deleted/12 text-deleted' },
  modified: { label: 'M', className: 'bg-warn-soft text-warn' },
  renamed: { label: 'R', className: 'bg-accent-soft text-accent' },
  copied: { label: 'C', className: 'bg-accent-soft text-accent' },
};

export function StatusBadge({ file, small }: { file: DiffFile; small?: boolean }) {
  const status = STATUS[file.status];
  const label = file.isUntracked ? 'U' : status.label;
  return (
    <span
      title={file.isUntracked ? 'untracked' : file.status}
      className={`inline-flex shrink-0 items-center justify-center rounded font-mono font-semibold ${small ? 'size-4 text-[10px]' : 'size-5 text-[11px]'} ${status.className}`}
    >
      {label}
    </span>
  );
}

export function ChangeStats({ additions, deletions }: { additions: number; deletions: number }) {
  const total = additions + deletions;
  const blocks = 5;
  const addBlocks = total === 0 ? 0 : Math.round((additions / total) * blocks);
  return (
    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11.5px]">
      <span className="text-added">+{additions}</span>
      <span className="text-deleted">−{deletions}</span>
      <span className="flex gap-px">
        {Array.from({ length: blocks }, (_, index) => (
          <span key={index} className={`size-[7px] rounded-[1.5px] ${index < addBlocks ? 'bg-added' : index < (total ? blocks : 0) ? 'bg-deleted' : 'bg-surface-3'}`} />
        ))}
      </span>
    </span>
  );
}

function ViewedToggle({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      onClick={onChange}
      className={`ml-1 inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[12.5px] font-medium transition-colors ${
        checked ? 'border-ok/30 bg-ok-soft text-ok' : 'border-line bg-surface text-fg-muted hover:bg-surface-2 hover:text-fg'
      }`}
    >
      <span className={`flex size-3.5 items-center justify-center rounded-[4px] border ${checked ? 'border-ok bg-ok text-surface' : 'border-line-strong'}`}>
        {checked && <Check className="size-2.5" strokeWidth={3.5} />}
      </span>
      Viewed
    </button>
  );
}
