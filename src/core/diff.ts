import { createHash } from 'node:crypto';
import { lstat, open, readFile, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { DiffFile, DiffLine } from '../shared/types.ts';
import { hashFile, parseUnifiedDiff } from './diff-parser.ts';
import { DIFF_FLAGS, git, listUntracked } from './git.ts';
import { resolveTarget, type Target } from './targets.ts';

const MAX_UNTRACKED_FILES = 1000;
const MAX_UNTRACKED_BYTES = 2 * 1024 * 1024;
const FULL_CONTEXT = '-U1000000';

export interface DiffResult {
  files: DiffFile[];
  fingerprint: string;
}

interface UntrackedCacheEntry {
  stamp: string;
  file: DiffFile;
}

const untrackedCache = new Map<string, UntrackedCacheEntry>();

export async function loadDiff(root: string, target: Target): Promise<DiffResult> {
  const resolved = await resolveTarget(root, target);
  const [patch, untracked] = await Promise.all([
    git(root, [...DIFF_FLAGS, ...resolved.diffArgs]),
    resolved.includeUntracked ? loadUntrackedFiles(root) : Promise.resolve([]),
  ]);

  const tracked = parseUnifiedDiff(patch);
  const trackedPaths = new Set(tracked.map((file) => file.path));
  const files = [...tracked, ...untracked.filter((file) => !trackedPaths.has(file.path))].sort((a, b) => comparePaths(a.path, b.path));

  const fingerprint = createHash('sha1');
  for (const file of files) fingerprint.update(`${file.path}\0${file.hash}\n`);
  return { files, fingerprint: fingerprint.digest('hex') };
}

export async function loadFullFileDiff(root: string, target: Target, file: Pick<DiffFile, 'path' | 'oldPath' | 'isUntracked'>): Promise<DiffFile | null> {
  if (file.isUntracked) return untrackedFile(root, file.path);
  const resolved = await resolveTarget(root, target);
  const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
  const patch = await git(root, [...DIFF_FLAGS, FULL_CONTEXT, ...resolved.diffArgs, '--', ...paths]);
  return parseUnifiedDiff(patch).find((candidate) => candidate.path === file.path) ?? null;
}

export async function loadRawPatch(root: string, target: Target): Promise<string> {
  const resolved = await resolveTarget(root, target);
  const patch = await git(root, [...DIFF_FLAGS, ...resolved.diffArgs]);
  if (!resolved.includeUntracked) return patch;

  const untracked = (await listUntracked(root)).filter((path) => !path.endsWith('/')).slice(0, MAX_UNTRACKED_FILES);
  const parts = await Promise.all(
    untracked.map((path) =>
      git(root, ['diff', '--no-color', '--no-ext-diff', '--no-index', '--src-prefix=a/', '--dst-prefix=b/', '--', '/dev/null', path], {
        allowExitCodes: [1],
      }),
    ),
  );
  return [patch, ...parts].filter(Boolean).join('');
}

async function loadUntrackedFiles(root: string): Promise<DiffFile[]> {
  const paths = (await listUntracked(root)).filter((path) => !path.endsWith('/')).slice(0, MAX_UNTRACKED_FILES);
  const files = await Promise.all(paths.map((path) => untrackedFile(root, path).catch(() => null)));
  return files.filter((file): file is DiffFile => file !== null);
}

async function untrackedFile(root: string, path: string): Promise<DiffFile | null> {
  const absolute = join(root, path);
  const stats = await lstat(absolute);
  const cacheKey = `${root}\0${path}`;
  const stamp = `${stats.mtimeMs}:${stats.size}:${stats.mode}`;
  const cached = untrackedCache.get(cacheKey);
  if (cached?.stamp === stamp) return cached.file;

  let content: string | null;
  let mode = stats.mode & 0o111 ? '100755' : '100644';
  if (stats.isSymbolicLink()) {
    content = await readlink(absolute);
    mode = '120000';
  } else if (!stats.isFile()) {
    return null;
  } else if (stats.size > MAX_UNTRACKED_BYTES || (await looksBinary(absolute))) {
    content = null;
  } else {
    content = await readFile(absolute, 'utf8');
  }

  const lines: DiffLine[] = [];
  if (content) {
    const endsWithNewline = content.endsWith('\n');
    const parts = (endsWithNewline ? content.slice(0, -1) : content).split('\n');
    parts.forEach((line, index) => lines.push({ type: 'add', content: line.replace(/\r$/, ''), oldNo: null, newNo: index + 1 }));
    if (!endsWithNewline && lines.length) lines[lines.length - 1].noNewline = true;
  }

  const base: Omit<DiffFile, 'hash'> = {
    path,
    oldPath: null,
    status: 'added',
    isBinary: content === null,
    isUntracked: true,
    oldMode: null,
    newMode: mode,
    additions: lines.length,
    deletions: 0,
    hunks: lines.length ? [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, section: '', lines }] : [],
  };
  const file: DiffFile = { ...base, hash: hashFile(base, content === null ? stamp : '') };
  untrackedCache.set(cacheKey, { stamp, file });
  return file;
}

async function looksBinary(path: string): Promise<boolean> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(8000);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return buffer.subarray(0, bytesRead).includes(0);
  } finally {
    await handle.close();
  }
}

function comparePaths(a: string, b: string): number {
  const aParts = a.split('/');
  const bParts = b.split('/');
  const length = Math.min(aParts.length, bParts.length);
  for (let i = 0; i < length; i++) {
    const aIsDir = i < aParts.length - 1;
    const bIsDir = i < bParts.length - 1;
    if (aParts[i] === bParts[i]) continue;
    if (aIsDir !== bIsDir) return aIsDir ? -1 : 1;
    return aParts[i].localeCompare(bParts[i]);
  }
  return aParts.length - bParts.length;
}
