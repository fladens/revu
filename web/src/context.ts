import { createContext, useContext } from 'react';
import type { Author, DiffFile, ThreadStatus } from '../../src/shared/types.ts';
import type { NewThread } from './lib/api.ts';

export interface ReviewActions {
  createThread: (input: NewThread) => Promise<unknown>;
  reply: (threadId: string, body: string, reopen?: boolean) => Promise<unknown>;
  setStatus: (threadId: string, status: ThreadStatus) => Promise<unknown>;
  editComment: (threadId: string, commentId: string, body: string) => Promise<unknown>;
  deleteComment: (threadId: string, commentId: string) => Promise<unknown>;
  toggleViewed: (file: DiffFile) => void;
  toggleCollapsed: (path: string) => void;
  openInEditor: (path: string, line?: number) => void;
  revealThread: (threadId: string) => void;
  revealFileThreads: (path: string) => void;
  loadFullFile: (file: DiffFile) => Promise<DiffFile | null>;
}

export interface ReviewContextValue {
  target: string;
  user: Author;
  actions: ReviewActions;
}

export const ReviewContext = createContext<ReviewContextValue | null>(null);

export function useReview(): ReviewContextValue {
  const value = useContext(ReviewContext);
  if (!value) throw new Error('ReviewContext missing');
  return value;
}
