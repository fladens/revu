import type { DiffLine, TourFileSource } from './types.ts';

export function tourLineNumber(source: Pick<TourFileSource, 'status'>, line: DiffLine): number | null {
  return source.status === 'deleted' ? line.oldNo : line.newNo;
}

export function linesInRange(source: TourFileSource, start: number, end: number): string[] {
  const result: string[] = [];
  for (const line of source.lines) {
    const number = tourLineNumber(source, line);
    if (number !== null && number >= start && number <= end) result.push(line.content);
  }
  return result;
}

export function lastLineNumber(source: TourFileSource): number {
  let last = 0;
  for (const line of source.lines) last = Math.max(last, tourLineNumber(source, line) ?? 0);
  return last;
}
