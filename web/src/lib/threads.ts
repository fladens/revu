import type { SessionState, Thread } from '../../../src/shared/types.ts';

export function orderedOpenThreads(session: SessionState): Thread[] {
  const fileIndex = new Map(session.files.map((file, index) => [file.path, index]));
  const rank = (thread: Thread): [number, number, number] => {
    if (thread.kind === 'general') return [-2, 0, 0];
    const index = thread.filePath ? fileIndex.get(thread.filePath) : undefined;
    if (index === undefined) return [-1, 0, 0];
    return [index, thread.kind === 'file' ? 0 : 1, thread.endLine ?? 0];
  };
  return session.threads
    .filter((thread) => thread.status === 'open')
    .map((thread) => ({ thread, rank: rank(thread) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2] || a.thread.createdAt.localeCompare(b.thread.createdAt))
    .map(({ thread }) => thread);
}
