import { Plus, UnfoldVertical } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import type { DiffFile, DiffLine, Side, Thread } from '../../../src/shared/types.ts';
import type { FileTokens, Token } from '../lib/highlight.ts';
import { lineNumber, splitRows, unifiedRows, wordDiffs, type Range } from '../lib/rows.ts';

export type ViewMode = 'split' | 'unified';

export interface LineSelection {
  side: Side;
  start: number;
  end: number;
}

interface DiffTableProps {
  file: DiffFile;
  viewMode: ViewMode;
  tokens: FileTokens | null;
  threadsAt: Map<string, Thread[]>;
  renderThread: (thread: Thread) => ReactNode;
  selection: LineSelection | null;
  composer: ReactNode;
  isFull: boolean;
  onExpand: () => void;
  onGutterDown: (side: Side, line: number, extend: boolean) => void;
  onGutterEnter: (side: Side, line: number) => void;
  readOnly?: boolean;
  highlightClass?: string;
}

export function threadKey(side: Side, line: number): string {
  return `${side}:${line}`;
}

export function DiffTable(props: DiffTableProps) {
  const { file, viewMode } = props;
  const words = wordDiffs(file);
  return viewMode === 'split' ? <SplitTable {...props} words={words} /> : <UnifiedTable {...props} words={words} />;
}

type TableProps = DiffTableProps & { words: Map<DiffLine, Range[]> };

function UnifiedTable({ file, tokens, threadsAt, renderThread, selection, composer, isFull, onExpand, onGutterDown, onGutterEnter, words, readOnly, highlightClass = 'is-selected' }: TableProps) {
  const rows = unifiedRows(file);
  return (
    <table className={`diff-table unified ${readOnly ? "read-only" : ""}`}>
      <colgroup>
        <col style={{ width: 50 }} />
        <col style={{ width: 50 }} />
        <col style={{ width: 22 }} />
        <col />
      </colgroup>
      <tbody>
        {rows.map((row) => {
          if (row.kind === 'hunk') return <HunkRow key={`h${row.index}`} row={row} colSpan={4} isFull={isFull} onExpand={onExpand} />;
          const { line } = row;
          const side: Side = line.type === 'del' ? 'old' : 'new';
          const number = lineNumber(line, side)!;
          const selected = isSelected(selection, side, number);
          const threads = collectThreads(threadsAt, line, line.type === 'context' ? ['old', 'new'] : [side]);
          const showComposer = selection && selection.side === side && selection.end === number && composer;
          const gutterHandlers = readOnly
            ? {}
            : {
                onMouseDown: (event: React.MouseEvent) => {
                  event.preventDefault();
                  onGutterDown(side, number, event.shiftKey);
                },
                onMouseEnter: () => onGutterEnter(side, number),
              };
          return (
            <Fragment key={`${line.oldNo}:${line.newNo}`}>
              <tr className={`${rowClass(line)} ${selected ? highlightClass : ''}`} data-line={`${side}:${number}`}>
                <td className="diff-num" {...gutterHandlers}>
                  {line.oldNo}
                </td>
                <td className="diff-num" {...gutterHandlers}>
                  {line.newNo}
                </td>
                <td className="diff-marker relative">
                  {!readOnly && <AddButton {...gutterHandlers} />}
                  {marker(line)}
                </td>
                <td className="diff-code">
                  <LineContent line={line} tokens={tokens?.[side].get(number)} ranges={words.get(line)} />
                </td>
              </tr>
              {threads.map((thread) => (
                <ThreadRow key={thread.id} colSpan={4}>
                  {renderThread(thread)}
                </ThreadRow>
              ))}
              {showComposer && <ThreadRow colSpan={4}>{composer}</ThreadRow>}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

function SplitTable({ file, tokens, threadsAt, renderThread, selection, composer, isFull, onExpand, onGutterDown, onGutterEnter, words }: TableProps) {
  const rows = splitRows(file);
  return (
    <table className="diff-table split">
      <colgroup>
        <col style={{ width: 50 }} />
        <col style={{ width: 20 }} />
        <col />
        <col style={{ width: 50 }} />
        <col style={{ width: 20 }} />
        <col />
      </colgroup>
      <tbody>
        {rows.map((row, index) => {
          if (row.kind === 'hunk') return <HunkRow key={`h${row.index}`} row={row} colSpan={6} isFull={isFull} onExpand={onExpand} />;
          const { left, right } = row;
          const leftThreads = left ? collectThreads(threadsAt, left, ['old']) : [];
          const rightThreads = right ? collectThreads(threadsAt, right, ['new']) : [];
          const leftComposer = left && selection?.side === 'old' && selection.end === left.oldNo && composer;
          const rightComposer = right && selection?.side === 'new' && selection.end === right.newNo && composer;
          const hasExtra = leftThreads.length || rightThreads.length || leftComposer || rightComposer;
          return (
            <Fragment key={index}>
              <tr data-line={right?.newNo ? `new:${right.newNo}` : left?.oldNo ? `old:${left.oldNo}` : undefined}>
                <SplitCells line={left} side="old" tokens={tokens} words={words} selection={selection} onGutterDown={onGutterDown} onGutterEnter={onGutterEnter} />
                <SplitCells line={right} side="new" tokens={tokens} words={words} selection={selection} onGutterDown={onGutterDown} onGutterEnter={onGutterEnter} />
              </tr>
              {hasExtra ? (
                <tr>
                  <td colSpan={3} className="border-r border-line px-3 py-2 align-top">
                    <div className="space-y-2">
                      {leftThreads.map((thread) => (
                        <Fragment key={thread.id}>{renderThread(thread)}</Fragment>
                      ))}
                      {leftComposer}
                    </div>
                  </td>
                  <td colSpan={3} className="px-3 py-2 align-top">
                    <div className="space-y-2">
                      {rightThreads.map((thread) => (
                        <Fragment key={thread.id}>{renderThread(thread)}</Fragment>
                      ))}
                      {rightComposer}
                    </div>
                  </td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

interface SplitCellsProps {
  line: DiffLine | null;
  side: Side;
  tokens: FileTokens | null;
  words: Map<DiffLine, Range[]>;
  selection: LineSelection | null;
  onGutterDown: DiffTableProps['onGutterDown'];
  onGutterEnter: DiffTableProps['onGutterEnter'];
}

function SplitCells({ line, side, tokens, words, selection, onGutterDown, onGutterEnter }: SplitCellsProps) {
  const border = side === 'old' ? 'border-r border-line' : '';
  if (!line) {
    return (
      <>
        <td className="diff-num cell-empty" />
        <td className="cell-empty" />
        <td className={`cell-empty ${border}`} />
      </>
    );
  }
  const number = lineNumber(line, side)!;
  const kind = line.type === 'add' ? 'add' : line.type === 'del' ? 'del' : null;
  const selected = isSelected(selection, side, number) ? 'is-selected' : '';
  const handlers = {
    onMouseDown: (event: React.MouseEvent) => {
      event.preventDefault();
      onGutterDown(side, number, event.shiftKey);
    },
    onMouseEnter: () => onGutterEnter(side, number),
  };
  return (
    <>
      <td className={`diff-num ${kind ? `gutter-${kind}` : ''} ${selected}`} {...handlers}>
        {number}
      </td>
      <td className={`diff-marker relative ${kind ? `cell-${kind}` : ''} ${kind === 'add' ? 'text-added' : kind === 'del' ? 'text-deleted' : ''} ${selected}`}>
        <AddButton {...handlers} />
        {marker(line)}
      </td>
      <td className={`diff-code ${kind ? `cell-${kind}` : ''} ${border} ${selected}`}>
        <LineContent line={line} tokens={tokens?.[side].get(number)} ranges={words.get(line)} />
      </td>
    </>
  );
}

function HunkRow({ row, colSpan, isFull, onExpand }: { row: { hunk: DiffFile['hunks'][number] }; colSpan: number; isFull: boolean; onExpand: () => void }) {
  if (isFull) return null;
  const { hunk } = row;
  return (
    <tr data-hunk>
      <td colSpan={colSpan} className="bg-[var(--diff-hunk-bg)] text-fg-subtle">
        <div className="flex items-center gap-2 py-0.5">
          <button
            type="button"
            onClick={onExpand}
            title="Expand full file"
            className="ml-[14px] inline-flex size-5 items-center justify-center rounded text-fg-muted hover:bg-accent hover:text-accent-fg"
          >
            <UnfoldVertical className="size-3.5" />
          </button>
          <span className="truncate">
            @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
            {hunk.section && <span className="ml-2 text-fg-muted">{hunk.section}</span>}
          </span>
        </div>
      </td>
    </tr>
  );
}

function ThreadRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-2">
        <div className="max-w-4xl">{children}</div>
      </td>
    </tr>
  );
}

function AddButton(handlers: { onMouseDown?: (event: React.MouseEvent) => void; onMouseEnter?: () => void }) {
  return (
    <span
      role="button"
      aria-label="Add comment"
      className="add-comment-btn z-[1] inline-flex size-[18px] cursor-pointer items-center justify-center rounded-md bg-accent text-accent-fg shadow-sm"
      {...handlers}
    >
      <Plus className="size-3" strokeWidth={3} />
    </span>
  );
}

function LineContent({ line, tokens, ranges }: { line: DiffLine; tokens: Token[] | undefined; ranges: Range[] | undefined }) {
  const wordClass = line.type === 'add' ? 'word-add' : 'word-del';
  const segments = tokens ?? [{ content: line.content, style: undefined }];
  if (!line.content) return <>{line.noNewline ? <NoNewline /> : '\u200b'}</>;

  const output: ReactNode[] = [];
  let position = 0;
  let key = 0;
  for (const token of segments) {
    const end = position + token.content.length;
    const cuts = [position, end];
    for (const [start, stop] of ranges ?? []) {
      if (start > position && start < end) cuts.push(start);
      if (stop > position && stop < end) cuts.push(stop);
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const [from, to] = [cuts[i], cuts[i + 1]];
      if (from === to) continue;
      const text = token.content.slice(from - position, to - position);
      const changed = ranges?.some(([start, stop]) => from >= start && from < stop);
      output.push(
        <span key={key++} className={`${token.style ? 'tok' : ''} ${changed ? wordClass : ''}`} style={token.style as React.CSSProperties | undefined}>
          {text}
        </span>,
      );
    }
    position = end;
  }
  if (line.noNewline) output.push(<NoNewline key="nl" />);
  return <>{output}</>;
}

function NoNewline() {
  return (
    <span className="ml-1 select-none text-deleted/80" title="No newline at end of file">
      ⏎̸
    </span>
  );
}

function marker(line: DiffLine): string {
  return line.type === 'add' ? '+' : line.type === 'del' ? '−' : '';
}

function rowClass(line: DiffLine): string {
  return line.type === 'add' ? 'row-add' : line.type === 'del' ? 'row-del' : '';
}

function isSelected(selection: LineSelection | null, side: Side, number: number): boolean {
  return Boolean(selection && selection.side === side && number >= selection.start && number <= selection.end);
}

function collectThreads(threadsAt: Map<string, Thread[]>, line: DiffLine, sides: Side[]): Thread[] {
  const result: Thread[] = [];
  for (const side of sides) {
    const number = lineNumber(line, side);
    if (number !== null) result.push(...(threadsAt.get(threadKey(side, number)) ?? []));
  }
  return result;
}
