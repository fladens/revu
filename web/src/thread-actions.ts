import { createContext, useContext } from 'react';
import type { ThreadStatus } from '../../src/shared/types.ts';

export interface ThreadActions {
  reply: (threadId: string, body: string, reopen?: boolean) => Promise<unknown>;
  setStatus: (threadId: string, status: ThreadStatus) => Promise<unknown>;
  editComment: (threadId: string, commentId: string, body: string) => Promise<unknown>;
  deleteComment: (threadId: string, commentId: string) => Promise<unknown>;
}

export const ThreadActionsContext = createContext<ThreadActions | null>(null);

export function useThreadActions(): ThreadActions {
  const value = useContext(ThreadActionsContext);
  if (!value) throw new Error('ThreadActionsContext missing');
  return value;
}
