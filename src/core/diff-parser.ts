import { createHash } from 'node:crypto';
import type { DiffFile, DiffLine, FileStatus, Hunk } from '../shared/types.ts';

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

export function parseUnifiedDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  const lines = patch.split('\n');
  let i = 0;

  while (i < lines.length) {
    if (!lines[i].startsWith('diff --git ')) {
      i++;
      continue;
    }
    const { file, next } = parseFile(lines, i);
    files.push(file);
    i = next;
  }

  return files;
}

function parseFile(lines: string[], start: number): { file: DiffFile; next: number } {
  const headerPaths = parseDiffGitLine(lines[start].slice('diff --git '.length));
  let oldPath: string | null = headerPaths?.oldPath ?? null;
  let newPath: string | null = headerPaths?.newPath ?? null;
  let status: FileStatus = 'modified';
  let isBinary = false;
  let oldMode: string | null = null;
  let newMode: string | null = null;
  let indexLine = '';
  const hunks: Hunk[] = [];

  let i = start + 1;
  while (i < lines.length && !lines[i].startsWith('diff --git ') && !lines[i].startsWith('@@')) {
    const line = lines[i];
    if (line.startsWith('new file mode ')) {
      status = 'added';
      newMode = line.slice('new file mode '.length);
    } else if (line.startsWith('deleted file mode ')) {
      status = 'deleted';
      oldMode = line.slice('deleted file mode '.length);
    } else if (line.startsWith('old mode ')) {
      oldMode = line.slice('old mode '.length);
    } else if (line.startsWith('new mode ')) {
      newMode = line.slice('new mode '.length);
    } else if (line.startsWith('rename from ')) {
      status = 'renamed';
      oldPath = unquote(line.slice('rename from '.length));
    } else if (line.startsWith('rename to ')) {
      newPath = unquote(line.slice('rename to '.length));
    } else if (line.startsWith('copy from ')) {
      status = 'copied';
      oldPath = unquote(line.slice('copy from '.length));
    } else if (line.startsWith('copy to ')) {
      newPath = unquote(line.slice('copy to '.length));
    } else if (line.startsWith('index ')) {
      indexLine = line;
    } else if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
      isBinary = true;
    } else if (line.startsWith('--- ')) {
      const path = stripPrefix(unquote(line.slice(4)), 'a/');
      if (path !== null) oldPath = path;
    } else if (line.startsWith('+++ ')) {
      const path = stripPrefix(unquote(line.slice(4)), 'b/');
      if (path !== null) newPath = path;
    }
    i++;
  }

  while (i < lines.length && lines[i].startsWith('@@')) {
    const { hunk, next } = parseHunk(lines, i);
    hunks.push(hunk);
    i = next;
  }

  let additions = 0;
  let deletions = 0;
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      if (line.type === 'add') additions++;
      else if (line.type === 'del') deletions++;
    }
  }

  const path = status === 'deleted' ? (oldPath ?? newPath ?? '') : (newPath ?? oldPath ?? '');
  const file: DiffFile = {
    path,
    oldPath: status === 'renamed' || status === 'copied' ? oldPath : null,
    status,
    isBinary,
    isUntracked: false,
    oldMode,
    newMode,
    additions,
    deletions,
    hunks,
    hash: '',
  };
  file.hash = hashFile(file, isBinary ? indexLine : '');
  return { file, next: i };
}

function parseHunk(lines: string[], start: number): { hunk: Hunk; next: number } {
  const match = HUNK_HEADER.exec(lines[start]);
  if (!match) throw new Error(`Invalid hunk header: ${lines[start]}`);
  const oldStart = Number(match[1]);
  const oldLines = match[2] === undefined ? 1 : Number(match[2]);
  const newStart = Number(match[3]);
  const newLines = match[4] === undefined ? 1 : Number(match[4]);
  const hunk: Hunk = { oldStart, oldLines, newStart, newLines, section: match[5] ?? '', lines: [] };

  let oldNo = oldStart;
  let newNo = newStart;
  let oldLeft = oldLines;
  let newLeft = newLines;
  let i = start + 1;

  while (i < lines.length && (oldLeft > 0 || newLeft > 0 || lines[i]?.startsWith('\\'))) {
    const raw = lines[i];
    if (raw.startsWith('\\')) {
      const previous = hunk.lines[hunk.lines.length - 1];
      if (previous) previous.noNewline = true;
      i++;
      continue;
    }
    const marker = raw[0];
    const content = raw.slice(1);
    let line: DiffLine;
    if (marker === '+') {
      line = { type: 'add', content, oldNo: null, newNo: newNo++ };
      newLeft--;
    } else if (marker === '-') {
      line = { type: 'del', content, oldNo: oldNo++, newNo: null };
      oldLeft--;
    } else {
      line = { type: 'context', content: marker === ' ' ? content : raw, oldNo: oldNo++, newNo: newNo++ };
      oldLeft--;
      newLeft--;
    }
    hunk.lines.push(line);
    i++;
  }

  return { hunk, next: i };
}

export function hashFile(file: Omit<DiffFile, 'hash'>, extra = ''): string {
  const hash = createHash('sha1');
  hash.update(`${file.status}\0${file.oldPath ?? ''}\0${file.path}\0${file.oldMode ?? ''}\0${file.newMode ?? ''}\0${extra}\0`);
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      hash.update(line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ');
      hash.update(line.content);
      hash.update(line.noNewline ? '\\\n' : '\n');
    }
  }
  return hash.digest('hex');
}

function parseDiffGitLine(rest: string): { oldPath: string; newPath: string } | null {
  if (rest.startsWith('"')) {
    const end = findQuoteEnd(rest, 0);
    const oldRaw = rest.slice(0, end + 1);
    const newRaw = rest.slice(end + 2);
    return { oldPath: stripPrefix(unquote(oldRaw), 'a/') ?? '', newPath: stripPrefix(unquote(newRaw), 'b/') ?? '' };
  }
  const half = (rest.length - 1) / 2;
  if (Number.isInteger(half) && rest.startsWith('a/') && rest.slice(half + 1).startsWith('b/')) {
    const oldPath = rest.slice(2, half);
    const newPath = rest.slice(half + 3);
    if (oldPath === newPath) return { oldPath, newPath };
  }
  const separator = rest.indexOf(' b/');
  if (separator === -1) return null;
  return {
    oldPath: stripPrefix(rest.slice(0, separator), 'a/') ?? '',
    newPath: stripPrefix(unquote(rest.slice(separator + 1)), 'b/') ?? '',
  };
}

function findQuoteEnd(value: string, start: number): number {
  for (let i = start + 1; i < value.length; i++) {
    if (value[i] === '\\') i++;
    else if (value[i] === '"') return i;
  }
  return value.length - 1;
}

function stripPrefix(path: string, prefix: string): string | null {
  if (path === '/dev/null') return null;
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

export function unquote(value: string): string {
  const trimmed = value.replace(/\t$/, '');
  if (!trimmed.startsWith('"') || !trimmed.endsWith('"')) return trimmed;
  const inner = trimmed.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i];
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'));
      continue;
    }
    const next = inner[i + 1];
    if (/[0-7]/.test(next)) {
      const octal = inner.slice(i + 1, i + 4);
      bytes.push(parseInt(octal, 8));
      i += 3;
    } else {
      bytes.push(ESCAPES[next] ?? next.charCodeAt(0));
      i++;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}
