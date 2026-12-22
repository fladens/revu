import { createContext, useContext } from 'react';
import type { Author, DiffFile } from '../../src/shared/types.ts';
import type { NewThread } from './lib/api.ts';
import type { ThreadActions } from './thread-actions.ts';

export interface ReviewActions extends ThreadActions {
  createThread: (input: NewThread) => Promise<unknown>;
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
