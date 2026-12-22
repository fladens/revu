import type { AgentSession, ChatItem, WorktreeInfo } from '../../../src/shared/agent.ts';
import type { DiffFile, SessionState, Side, TargetSuggestion, Thread, ThreadStatus, TourSummary, TourView } from '../../../src/shared/types.ts';

async function request<T>(target: string, path: string, init?: { method?: string; body?: unknown; params?: Record<string, string> }): Promise<T> {
  const params = new URLSearchParams({ target, ...init?.params });
  const response = await fetch(`${path}?${params}`, {
    method: init?.method ?? 'GET',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json', 'X-Revu': '1' } : { 'X-Revu': '1' },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
}

export interface NewThread {
  kind: Thread['kind'];
  filePath?: string;
  side?: Side;
  startLine?: number;
  endLine?: number;
  body: string;
}

export const api = {
  state: (target: string) => request<SessionState>(target, '/api/state'),
  targets: (target: string) => request<TargetSuggestion[]>(target, '/api/targets'),
  fullFile: (target: string, file: DiffFile) =>
    request<DiffFile | null>(target, '/api/file', {
      params: { path: file.path, oldPath: file.oldPath ?? '', untracked: file.isUntracked ? '1' : '0' },
    }),
  setViewed: (target: string, path: string, hash: string, viewed: boolean) =>
    request(target, '/api/viewed', { method: 'POST', body: { path, hash, viewed } }),
  createThread: (target: string, input: NewThread) => request<Thread>(target, '/api/threads', { method: 'POST', body: input }),
  reply: (target: string, threadId: string, body: string, reopen = false) =>
    request<Thread>(target, `/api/threads/${threadId}/comments`, { method: 'POST', body: { body, reopen } }),
  editComment: (target: string, threadId: string, commentId: string, body: string) =>
    request<Thread>(target, `/api/threads/${threadId}/comments/${commentId}`, { method: 'PATCH', body: { body } }),
  deleteComment: (target: string, threadId: string, commentId: string) =>
    request(target, `/api/threads/${threadId}/comments/${commentId}`, { method: 'DELETE' }),
  setStatus: (target: string, threadId: string, status: ThreadStatus) =>
    request<Thread>(target, `/api/threads/${threadId}/status`, { method: 'POST', body: { status } }),
  deleteThread: (target: string, threadId: string) => request(target, `/api/threads/${threadId}`, { method: 'DELETE' }),
  tours: () => request<TourSummary[]>('work', '/api/tours'),
  tour: (id: string) => request<TourView>('work', `/api/tours/${encodeURIComponent(id)}`),
  deleteTour: (id: string) => request('work', `/api/tours/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  tourThreads: (tourId: string) => {
    const base = `/api/tours/${encodeURIComponent(tourId)}/threads`;
    return {
      create: (stepId: string, body: string) => request<Thread>('work', base, { method: 'POST', body: { stepId, body } }),
      reply: (threadId: string, body: string, reopen = false) => request<Thread>('work', `${base}/${threadId}/comments`, { method: 'POST', body: { body, reopen } }),
      editComment: (threadId: string, commentId: string, body: string) =>
        request<Thread>('work', `${base}/${threadId}/comments/${commentId}`, { method: 'PATCH', body: { body } }),
      deleteComment: (threadId: string, commentId: string) => request('work', `${base}/${threadId}/comments/${commentId}`, { method: 'DELETE' }),
      setStatus: (threadId: string, status: ThreadStatus) => request<Thread>('work', `${base}/${threadId}/status`, { method: 'POST', body: { status } }),
    };
  },
  agents: () => request<AgentSession[]>('work', '/api/agents'),
  agentTranscript: (pid: number) => request<{ items: ChatItem[] }>('work', `/api/agents/${pid}/transcript`),
  agentPrompt: (pid: number, text: string) => request<{ ok: boolean; queued: boolean }>('work', `/api/agents/${pid}/prompt`, { method: 'POST', body: { text } }),
  agentAbort: (pid: number) => request('work', `/api/agents/${pid}/abort`, { method: 'POST', body: {} }),
  worktrees: () => request<WorktreeInfo[]>('work', '/api/worktrees'),
  openWorktree: (path: string) => request<{ url: string | null }>('work', '/api/worktrees/open', { method: 'POST', body: { path } }),
  openInEditor: (target: string, path: string, line?: number) =>
    request(target, '/api/open-in-editor', { method: 'POST', body: { path, line } }),
};

export function subscribe(target: string, onChange: () => void, tour?: string): () => void {
  const source = new EventSource(`/api/events?${new URLSearchParams(tour ? { target, tour } : { target })}`);
  source.addEventListener('diff', onChange);
  source.addEventListener('store', onChange);
  source.addEventListener('tour', onChange);
  return () => source.close();
}
