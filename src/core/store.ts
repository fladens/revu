import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Author, DiffFile, Side, StoreData, Thread, ThreadStatus, ViewedState } from '../shared/types.ts';

export const REVU_HOME = process.env.REVU_HOME ?? join(homedir(), '.revu');

export function repoId(root: string): string {
  const slug = basename(root).replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${slug}-${createHash('sha1').update(root).digest('hex').slice(0, 10)}`;
}

export function storePath(root: string, targetKey: string): string {
  return join(repoDir(root), `${encodeURIComponent(targetKey)}.json`);
}

export async function storeMtime(root: string, targetKey: string): Promise<number> {
  return stat(storePath(root, targetKey)).then(
    (stats) => stats.mtimeMs,
    () => 0,
  );
}

export async function readStore(root: string, targetKey: string): Promise<StoreData> {
  try {
    const data = JSON.parse(await readFile(storePath(root, targetKey), 'utf8')) as StoreData;
    return { version: 1, targetKey, threads: data.threads ?? [], viewed: data.viewed ?? {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { version: 1, targetKey, threads: [], viewed: {} };
  }
}

const writeQueues = new Map<string, Promise<unknown>>();

export function updateStore<T>(root: string, targetKey: string, update: (data: StoreData) => T): Promise<T> {
  const path = storePath(root, targetKey);
  const previous = writeQueues.get(path) ?? Promise.resolve();
  const next = previous.then(async () => {
    const data = await readStore(root, targetKey);
    const result = update(data);
    await writeJsonAtomic(path, data);
    return result;
  });
  writeQueues.set(
    path,
    next.catch(() => undefined),
  );
  return next;
}

export async function writeJsonAtomic(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`);
  await rename(temporary, path);
}

export function repoDir(root: string): string {
  return join(REVU_HOME, 'repos', repoId(root));
}

export function viewedStates(data: StoreData, files: DiffFile[]): Record<string, ViewedState> {
  const states: Record<string, ViewedState> = {};
  for (const file of files) {
    const entry = data.viewed[file.path];
    if (entry) states[file.path] = entry.hash === file.hash ? 'viewed' : 'changed';
  }
  return states;
}

export function setViewed(data: StoreData, path: string, hash: string | null): void {
  if (hash) data.viewed[path] = { hash, viewedAt: new Date().toISOString() };
  else delete data.viewed[path];
}

export interface ThreadContainer {
  threads: Thread[];
}

export interface NewThreadInput {
  kind: Thread['kind'];
  filePath: string | null;
  side?: Side | null;
  startLine?: number | null;
  endLine?: number | null;
  anchorContent?: string[] | null;
  body: string;
  author: Author;
  stepId?: string;
}

export function addThread(data: ThreadContainer, input: NewThreadInput): Thread {
  const now = new Date().toISOString();
  const isLine = input.kind === 'line';
  const thread: Thread = {
    id: randomUUID(),
    kind: input.kind,
    filePath: input.kind === 'general' ? null : input.filePath,
    side: isLine ? (input.side ?? 'new') : null,
    startLine: isLine ? (input.startLine ?? null) : null,
    endLine: isLine ? (input.endLine ?? input.startLine ?? null) : null,
    anchorContent: isLine ? (input.anchorContent ?? null) : null,
    status: 'open',
    comments: [{ id: randomUUID(), author: input.author, body: input.body, createdAt: now, updatedAt: now }],
    resolution: null,
    createdAt: now,
    updatedAt: now,
    ...(input.stepId ? { stepId: input.stepId } : {}),
  };
  data.threads.push(thread);
  return thread;
}

export function findThread(data: ThreadContainer, idOrPrefix: string): Thread {
  const matches = data.threads.filter((thread) => thread.id === idOrPrefix || thread.id.startsWith(idOrPrefix));
  if (matches.length === 0) throw new Error(`Thread not found: ${idOrPrefix}`);
  if (matches.length > 1) throw new Error(`Thread id prefix is ambiguous: ${idOrPrefix}`);
  return matches[0];
}

export function addReply(data: ThreadContainer, threadId: string, author: Author, body: string): Thread {
  const thread = findThread(data, threadId);
  const now = new Date().toISOString();
  thread.comments.push({ id: randomUUID(), author, body, createdAt: now, updatedAt: now });
  thread.updatedAt = now;
  return thread;
}

export function setThreadStatus(data: ThreadContainer, threadId: string, status: ThreadStatus, resolution: string | null = null): Thread {
  const thread = findThread(data, threadId);
  thread.status = status;
  thread.resolution = status === 'open' ? null : resolution;
  thread.updatedAt = new Date().toISOString();
  return thread;
}

export function deleteThread(data: ThreadContainer, threadId: string): void {
  const thread = findThread(data, threadId);
  data.threads = data.threads.filter((candidate) => candidate.id !== thread.id);
}

export function editComment(data: ThreadContainer, threadId: string, commentId: string, body: string): Thread {
  const thread = findThread(data, threadId);
  const comment = thread.comments.find((candidate) => candidate.id === commentId);
  if (!comment) throw new Error(`Comment not found: ${commentId}`);
  comment.body = body;
  comment.updatedAt = new Date().toISOString();
  thread.updatedAt = comment.updatedAt;
  return thread;
}

export function deleteComment(data: ThreadContainer, threadId: string, commentId: string): void {
  const thread = findThread(data, threadId);
  thread.comments = thread.comments.filter((comment) => comment.id !== commentId);
  if (thread.comments.length === 0) deleteThread(data, thread.id);
}

export function anchorLines(file: DiffFile | undefined, side: Side, start: number, end: number): string[] | null {
  if (!file) return null;
  const result: string[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const number = side === 'new' ? line.newNo : line.oldNo;
      if (number !== null && number >= start && number <= end) result.push(line.content);
    }
  }
  return result.length === end - start + 1 ? result : null;
}
