import { ChevronsDownUp, ChevronsUpDown, ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { tourLineNumber } from '../../../src/shared/tour-lines.ts';
import type { DiffFile, TourFileSource } from '../../../src/shared/types.ts';
import { DiffTable } from '../components/DiffTable.tsx';
import { cachedTokens, highlightFile, type FileTokens } from '../lib/highlight.ts';

const EXPAND_STEP = 15;

interface CodeExcerptProps {
  source: TourFileSource;
  startLine: number;
  endLine: number;
  context: number;
}

export function CodeExcerpt({ source, startLine, endLine, context }: CodeExcerptProps) {
  const [extraAbove, setExtraAbove] = useState(0);
  const [extraBelow, setExtraBelow] = useState(0);
  const [full, setFull] = useState(false);
  const whole = useMemo(() => sourceAsDiffFile(source), [source]);
  const [tokens, setTokens] = useState<FileTokens | null>(() => cachedTokens(whole) ?? null);

  useEffect(() => {
    let cancelled = false;
    void highlightFile(whole).then((result) => !cancelled && setTokens(result));
    return () => {
      cancelled = true;
    };
  }, [whole]);

  const numbers = source.lines.map((line) => tourLineNumber(source, line));
  const low = full ? 1 : Math.max(1, startLine - context - extraAbove);
  const high = full ? Number.POSITIVE_INFINITY : endLine + context + extraBelow;
  const first = Math.max(
    numbers.findIndex((number) => number !== null && number >= low),
    0,
  );
  const lastFound = numbers.findLastIndex((number) => number !== null && number <= high);
  const last = lastFound === -1 ? source.lines.length - 1 : lastFound;
  const slice = source.lines.slice(first, last + 1);
  const hiddenAbove = first;
  const hiddenBelow = source.lines.length - 1 - last;
  const display: DiffFile = { ...whole, hunks: [{ ...whole.hunks[0], lines: slice }], hash: `${whole.hash}:${first}:${last}` };
  const side = source.status === 'deleted' ? 'old' : 'new';

  return (
    <div className="border-y border-line">
      {hiddenAbove > 0 && <ExpandBar direction="up" hidden={hiddenAbove} onMore={() => setExtraAbove((value) => value + EXPAND_STEP)} onFull={() => setFull(true)} />}
      <DiffTable
        file={display}
        viewMode="unified"
        tokens={tokens}
        threadsAt={new Map()}
        renderThread={() => null}
        selection={{ side, start: startLine, end: endLine }}
        composer={null}
        isFull
        onExpand={() => undefined}
        onGutterDown={() => undefined}
        onGutterEnter={() => undefined}
        readOnly
        highlightClass="is-focus"
      />
      {hiddenBelow > 0 && <ExpandBar direction="down" hidden={hiddenBelow} onMore={() => setExtraBelow((value) => value + EXPAND_STEP)} onFull={() => setFull(true)} />}
      {full && (
        <button
          type="button"
          onClick={() => {
            setFull(false);
            setExtraAbove(0);
            setExtraBelow(0);
          }}
          className="flex w-full items-center justify-center gap-1.5 bg-[var(--diff-hunk-bg)] py-1 text-[12px] text-fg-muted hover:text-fg"
        >
          <ChevronsDownUp className="size-3.5" /> Collapse to excerpt
        </button>
      )}
    </div>
  );
}

function ExpandBar({ direction, hidden, onMore, onFull }: { direction: 'up' | 'down'; hidden: number; onMore: () => void; onFull: () => void }) {
  const Icon = direction === 'up' ? ChevronUp : ChevronDown;
  return (
    <div className="flex items-center gap-3 bg-[var(--diff-hunk-bg)] px-3 py-1 font-mono text-[11.5px] text-fg-subtle">
      <button type="button" onClick={onMore} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-fg-muted hover:bg-accent hover:text-accent-fg">
        <Icon className="size-3.5" /> {Math.min(EXPAND_STEP, hidden)} more
      </button>
      <button type="button" onClick={onFull} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-fg-muted hover:bg-accent hover:text-accent-fg">
        <ChevronsUpDown className="size-3.5" /> Full file
      </button>
      <span className="ml-auto">{hidden} lines hidden</span>
    </div>
  );
}

function sourceAsDiffFile(source: TourFileSource): DiffFile {
  return {
    path: source.path,
    oldPath: null,
    status: source.status === 'unchanged' || source.status === 'missing' ? 'modified' : source.status,
    isBinary: false,
    isUntracked: false,
    oldMode: null,
    newMode: null,
    additions: 0,
    deletions: 0,
    hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, section: '', lines: source.lines }],
    hash: `tour:${source.hash}`,
  };
}
