import { Check, ChevronRight, EyeOff, MessageSquare, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DiffFile, ViewedState } from '../../../src/shared/types.ts';
import { buildTree, type DirNode, type TreeNode } from '../lib/tree.ts';
import { StatusBadge } from './FileCard.tsx';

interface SidebarProps {
  files: DiffFile[];
  viewed: Record<string, ViewedState>;
  openCounts: Map<string, number>;
  activePath: string | null;
  searchRef: React.RefObject<HTMLInputElement | null>;
  onSelect: (path: string) => void;
  onSelectComments: (path: string) => void;
}

export function Sidebar({ files, viewed, openCounts, activePath, searchRef, onSelect, onSelectComments }: SidebarProps) {
  const [query, setQuery] = useState('');
  const [hideViewed, setHideViewed] = useState(false);
  const [onlyCommented, setOnlyCommented] = useState(false);
  const [closedDirs, setClosedDirs] = useState<Set<string>>(new Set());
  const list = useRef<HTMLDivElement>(null);

  const needle = query.trim().toLowerCase();
  const filtered = files.filter(
    (file) =>
      (!needle || file.path.toLowerCase().includes(needle)) &&
      (!hideViewed || viewed[file.path] !== 'viewed') &&
      (!onlyCommented || (openCounts.get(file.path) ?? 0) > 0),
  );
  const tree = buildTree(filtered);
  const viewedCount = files.filter((file) => viewed[file.path] === 'viewed').length;
  const progress = files.length ? viewedCount / files.length : 0;

  useEffect(() => {
    if (!activePath) return;
    const element = list.current?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(activePath)}"]`);
    element?.scrollIntoView({ block: 'nearest' });
  }, [activePath]);

  function toggleDir(path: string) {
    setClosedDirs((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function renderNode(node: TreeNode, depth: number): React.ReactNode {
    if (node.kind === 'dir') return <DirRow key={`d:${node.path}`} node={node} depth={depth} closed={!needle && closedDirs.has(node.path)} onToggle={toggleDir} renderNode={renderNode} />;
    const { file } = node;
    const state = viewed[file.path];
    const open = openCounts.get(file.path) ?? 0;
    const active = file.path === activePath;
    return (
      <button
        key={file.path}
        type="button"
        data-tree-path={file.path}
        onClick={() => onSelect(file.path)}
        style={{ paddingLeft: depth * 12 + 10 }}
        className={`group flex h-7 w-full items-center gap-2 rounded-md pr-2 text-left text-[12.5px] ${
          active ? 'bg-accent-soft text-fg' : 'text-fg-muted hover:bg-surface-2 hover:text-fg'
        }`}
      >
        <StatusBadge file={file} small />
        <span className={`min-w-0 flex-1 truncate ${state === 'viewed' ? 'text-fg-subtle line-through decoration-fg-subtle/40' : ''}`}>{node.name}</span>
        {open > 0 && (
          <span
            role="button"
            title="Jump to open comments"
            onClick={(event) => {
              event.stopPropagation();
              onSelectComments(file.path);
            }}
            className="flex shrink-0 items-center gap-0.5 rounded px-1 text-[11px] font-medium text-accent hover:bg-accent-soft"
          >
            <MessageSquare className="size-3" />
            {open}
          </span>
        )}
        {state === 'viewed' && <Check className="size-3.5 shrink-0 text-ok" />}
        {state === 'changed' && <span title="Changed since viewed" className="size-2 shrink-0 rounded-full bg-warn" />}
      </button>
    );
  }

  return (
    <aside className="sticky top-[var(--topbar-h)] flex h-[calc(100vh-var(--topbar-h))] w-[300px] shrink-0 flex-col border-r border-line bg-surface">
      <div className="space-y-2 border-b border-line p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setQuery('');
                event.currentTarget.blur();
              } else if (event.key === 'Enter' && filtered[0]) {
                onSelect(filtered[0].path);
                event.currentTarget.blur();
              }
            }}
            placeholder="Filter files…"
            className="h-8 w-full rounded-md border border-line bg-surface-2 pr-7 pl-8 text-[12.5px] outline-none placeholder:text-fg-subtle focus:border-accent/60 focus:ring-3 focus:ring-accent-soft"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="absolute top-1/2 right-2 -translate-y-1/2 text-fg-subtle hover:text-fg" aria-label="Clear">
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <div className="flex gap-1.5">
          <FilterChip active={hideViewed} onClick={() => setHideViewed((value) => !value)}>
            <EyeOff className="size-3" /> Hide viewed
          </FilterChip>
          <FilterChip active={onlyCommented} onClick={() => setOnlyCommented((value) => !value)}>
            <MessageSquare className="size-3" /> Open comments
          </FilterChip>
        </div>
      </div>
      <div ref={list} className="scrollbar-thin flex-1 overflow-y-auto p-1.5">
        {tree.length ? tree.map((node) => renderNode(node, 0)) : <p className="px-3 py-6 text-center text-[12.5px] text-fg-subtle">No matching files</p>}
      </div>
      <div className="border-t border-line px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-fg-muted">
          <span>Viewed</span>
          <span className="font-mono">
            {viewedCount}/{files.length}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-ok transition-[width] duration-300" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
    </aside>
  );
}

function DirRow({
  node,
  depth,
  closed,
  onToggle,
  renderNode,
}: {
  node: DirNode;
  depth: number;
  closed: boolean;
  onToggle: (path: string) => void;
  renderNode: (node: TreeNode, depth: number) => React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={() => onToggle(node.path)}
        style={{ paddingLeft: depth * 12 + 6 }}
        className="flex h-7 w-full items-center gap-1 rounded-md pr-2 text-left text-[12.5px] text-fg-muted hover:bg-surface-2"
      >
        <ChevronRight className={`size-3.5 shrink-0 text-fg-subtle transition-transform ${closed ? '' : 'rotate-90'}`} />
        <span className="truncate">{node.name}</span>
      </button>
      {!closed && node.children.map((child) => renderNode(child, depth + 1))}
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11.5px] font-medium transition-colors ${
        active ? 'border-accent/40 bg-accent-soft text-accent' : 'border-line text-fg-muted hover:bg-surface-2'
      }`}
    >
      {children}
    </button>
  );
}
