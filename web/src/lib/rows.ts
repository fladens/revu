import type { DiffFile, DiffLine, Hunk, Side } from '../../../src/shared/types.ts';

export type Range = [start: number, end: number];

export type UnifiedRow = { kind: 'hunk'; hunk: Hunk; index: number } | { kind: 'line'; line: DiffLine };

export type SplitRow = { kind: 'hunk'; hunk: Hunk; index: number } | { kind: 'pair'; left: DiffLine | null; right: DiffLine | null };

export function unifiedRows(file: DiffFile): UnifiedRow[] {
  const rows: UnifiedRow[] = [];
  file.hunks.forEach((hunk, index) => {
    rows.push({ kind: 'hunk', hunk, index });
    for (const line of hunk.lines) rows.push({ kind: 'line', line });
  });
  return rows;
}

export function splitRows(file: DiffFile): SplitRow[] {
  const rows: SplitRow[] = [];
  file.hunks.forEach((hunk, index) => {
    rows.push({ kind: 'hunk', hunk, index });
    for (const block of changeBlocks(hunk)) {
      if (block.kind === 'context') {
        rows.push({ kind: 'pair', left: block.line, right: block.line });
        continue;
      }
      const length = Math.max(block.dels.length, block.adds.length);
      for (let i = 0; i < length; i++) rows.push({ kind: 'pair', left: block.dels[i] ?? null, right: block.adds[i] ?? null });
    }
  });
  return rows;
}

type Block = { kind: 'context'; line: DiffLine } | { kind: 'change'; dels: DiffLine[]; adds: DiffLine[] };

function changeBlocks(hunk: Hunk): Block[] {
  const blocks: Block[] = [];
  let current: { kind: 'change'; dels: DiffLine[]; adds: DiffLine[] } | null = null;
  for (const line of hunk.lines) {
    if (line.type === 'context') {
      current = null;
      blocks.push({ kind: 'context', line });
      continue;
    }
    if (!current || (line.type === 'del' && current.adds.length > 0)) {
      current = { kind: 'change', dels: [], adds: [] };
      blocks.push(current);
    }
    if (line.type === 'del') current.dels.push(line);
    else current.adds.push(line);
  }
  return blocks;
}

export function wordDiffs(file: DiffFile): Map<DiffLine, Range[]> {
  const result = new Map<DiffLine, Range[]>();
  for (const hunk of file.hunks) {
    for (const block of changeBlocks(hunk)) {
      if (block.kind !== 'change') continue;
      const pairs = Math.min(block.dels.length, block.adds.length);
      for (let i = 0; i < pairs; i++) {
        const ranges = diffWords(block.dels[i].content, block.adds[i].content);
        if (!ranges) continue;
        result.set(block.dels[i], ranges.old);
        result.set(block.adds[i], ranges.new);
      }
    }
  }
  return result;
}

const TOKEN = /\w+|\s+|[^\w\s]/g;

function diffWords(a: string, b: string): { old: Range[]; new: Range[] } | null {
  if (a === b || a.length > 1000 || b.length > 1000) return null;
  const aTokens = a.match(TOKEN) ?? [];
  const bTokens = b.match(TOKEN) ?? [];
  if (aTokens.length * bTokens.length > 60_000) return null;

  const n = aTokens.length;
  const m = bTokens.length;
  const lcs: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = aTokens[i] === bTokens[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const oldRanges: Range[] = [];
  const newRanges: Range[] = [];
  let unchanged = 0;
  let i = 0;
  let j = 0;
  let aPos = 0;
  let bPos = 0;
  while (i < n || j < m) {
    if (i < n && j < m && aTokens[i] === bTokens[j]) {
      unchanged += aTokens[i].length;
      aPos += aTokens[i++].length;
      bPos += bTokens[j++].length;
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      pushRange(newRanges, bPos, bPos + bTokens[j].length);
      bPos += bTokens[j++].length;
    } else {
      pushRange(oldRanges, aPos, aPos + aTokens[i].length);
      aPos += aTokens[i++].length;
    }
  }

  const longest = Math.max(a.trim().length, b.trim().length);
  if (longest === 0 || unchanged / Math.max(a.length, b.length) < 0.35) return null;
  return { old: oldRanges, new: newRanges };
}

function pushRange(ranges: Range[], start: number, end: number): void {
  const last = ranges[ranges.length - 1];
  if (last && last[1] === start) last[1] = end;
  else ranges.push([start, end]);
}

export function lineNumber(line: DiffLine, side: Side): number | null {
  return side === 'old' ? line.oldNo : line.newNo;
}

export function totalLines(file: DiffFile): number {
  return file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
}
