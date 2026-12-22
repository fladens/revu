import type { DiffFile, Thread } from '../../../src/shared/types.ts';

export function relativeTime(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export type Severity = 'must-fix' | 'suggestion' | 'question' | 'nit';

const SEVERITY = /^\s*\[(must-fix|suggestion|question|nit)\]\s*/i;

export function splitSeverity(body: string): { severity: Severity | null; body: string } {
  const match = SEVERITY.exec(body);
  if (!match) return { severity: null, body };
  return { severity: match[1].toLowerCase() as Severity, body: body.slice(match[0].length) };
}

export function fileDomId(path: string): string {
  return `file-${encodeURIComponent(path)}`;
}

export function threadLocation(thread: Thread): string {
  if (thread.kind === 'general') return 'General';
  if (thread.kind === 'file') return thread.filePath ?? '';
  const range = thread.endLine !== thread.startLine ? `L${thread.startLine}–${thread.endLine}` : `L${thread.startLine}`;
  return `${thread.side === 'old' ? 'Old ' : ''}${range}`;
}

export function isOutdated(thread: Thread, file: DiffFile | undefined): boolean {
  if (thread.kind !== 'line' || !thread.anchorContent || !file || thread.startLine === null || thread.endLine === null) return false;
  const current: string[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const number = thread.side === 'old' ? line.oldNo : line.newNo;
      if (number !== null && number >= thread.startLine && number <= thread.endLine) current.push(line.content);
    }
  }
  if (current.length !== thread.anchorContent.length) return current.length > 0;
  return current.some((line, index) => line !== thread.anchorContent![index]);
}

const GENERATED = [/(^|\/)pnpm-lock\.yaml$/, /(^|\/)package-lock\.json$/, /(^|\/)yarn\.lock$/, /(^|\/)bun\.lockb?$/, /(^|\/)Cargo\.lock$/, /(^|\/)go\.sum$/, /\.min\.(js|css)$/, /\.snap$/];

export function isGenerated(path: string): boolean {
  return GENERATED.some((pattern) => pattern.test(path));
}

export function isTyping(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}
