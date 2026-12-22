import { FileX2, Loader2, MessageSquarePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { SessionState, Thread } from '../../src/shared/types.ts';
import { AgentPanel } from './components/AgentPanel.tsx';
import { Composer } from './components/Composer.tsx';
import type { ViewMode } from './components/DiffTable.tsx';
import { FileCard } from './components/FileCard.tsx';
import { ShortcutsDialog } from './components/ShortcutsDialog.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ThreadView } from './components/ThreadView.tsx';
import { TopBar } from './components/TopBar.tsx';
import { Button } from './components/ui.tsx';
import { ReviewContext, type ReviewActions, type ReviewContextValue } from './context.ts';
import { ThreadActionsContext } from './thread-actions.ts';
import { api, subscribe } from './lib/api.ts';
import { isTyping } from './lib/format.ts';
import { isFileHeaderAtTop, preserveScroll, scrollToFile, scrollToThread, topOffset } from './lib/scroll.ts';
import { orderedOpenThreads } from './lib/threads.ts';
import { nextTheme, useTheme } from './lib/theme.ts';

export function App() {
  const [target, setTarget] = useState(() => new URLSearchParams(location.search).get('target') || 'work');
  const [session, setSession] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() => initialViewMode());
  const [theme, setTheme] = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('revu-sidebar') !== 'closed');
  const [collapseOverrides, setCollapseOverrides] = useState<Record<string, boolean>>({});
  const [activePath, setActivePath] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [agentOpen, setAgentOpen] = useState(() => localStorage.getItem('revu-agent') === 'open');
  const [generalComposer, setGeneralComposer] = useState(false);
  const [threadCursor, setThreadCursor] = useState<{ id: string; index: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const restoredScroll = useRef(false);
  const threadCache = useRef(new Map<string, { signature: string; threads: Thread[] }>());

  const latest = useRef({ session, target, collapseOverrides, activePath, threadCursor });
  latest.current = { session, target, collapseOverrides, activePath, threadCursor };

  const files = session?.files ?? [];
  const openThreads = session ? orderedOpenThreads(session) : [];
  const cursorPosition = threadCursor ? openThreads.findIndex((thread) => thread.id === threadCursor.id) + 1 : 0;
  const openCounts = new Map<string, number>();
  for (const thread of openThreads) if (thread.filePath) openCounts.set(thread.filePath, (openCounts.get(thread.filePath) ?? 0) + 1);
  const filePaths = new Set(files.map((file) => file.path));
  const generalThreads = session?.threads.filter((thread) => thread.kind === 'general') ?? [];
  const orphanThreads = session?.threads.filter((thread) => thread.kind !== 'general' && thread.filePath && !filePaths.has(thread.filePath)) ?? [];

  const actionsRef = useRef<ReviewActions | null>(null);
  actionsRef.current ??= createActions();
  const contextValue = useStableContext(target, session, actionsRef.current);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      api
        .state(target)
        .then((next) => {
          if (cancelled) return;
          setError(null);
          setSession((previous) => mergeSession(previous, next));
        })
        .catch((cause: unknown) => !cancelled && setError(cause instanceof Error ? cause.message : String(cause)));
    };
    const unsubscribe = subscribe(target, () => {
      clearTimeout(timer);
      timer = setTimeout(load, 120);
    });
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [target]);

  useEffect(() => {
    localStorage.setItem('revu-view', viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem('revu-sidebar', sidebarOpen ? 'open' : 'closed');
  }, [sidebarOpen]);

  useEffect(() => {
    localStorage.setItem('revu-agent', agentOpen ? 'open' : 'closed');
  }, [agentOpen]);

  useEffect(() => {
    document.title = session ? `${session.target.label} · ${session.repo.name} · revu` : 'revu';
  }, [session]);

  useEffect(() => {
    if (!session || restoredScroll.current) return;
    restoredScroll.current = true;
    const path = decodeURIComponent(location.hash.slice(1));
    if (path && session.files.some((file) => file.path === path)) requestAnimationFrame(() => scrollToFile(path, false));
  }, [session]);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const sections = document.querySelectorAll<HTMLElement>('section[data-path]');
        let current: string | null = sections[0]?.dataset.path ?? null;
        for (const section of sections) {
          if (section.getBoundingClientRect().top <= topOffset() + 8) current = section.dataset.path ?? null;
          else break;
        }
        if (current !== latest.current.activePath) {
          setActivePath(current);
          if (current) history.replaceState(null, '', `${location.search}#${encodeURIComponent(current)}`);
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [session !== null]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape') {
        setShowShortcuts(false);
        return;
      }
      if (isTyping(event)) return;
      const { session: current, activePath: active } = latest.current;
      const ordered = current?.files ?? [];
      const index = ordered.findIndex((file) => file.path === active);
      const activeFile = ordered[index];
      const handlers: Record<string, () => void> = {
        j: () => ordered[index + 1] && scrollToFile(ordered[index + 1].path),
        k: () => {
          const previous = ordered[Math.max(isFileHeaderAtTop(active) ? index - 1 : index, 0)];
          if (previous) scrollToFile(previous.path);
        },
        n: () => navigateThreads(1),
        p: () => navigateThreads(-1),
        r: () => activeFile && actionsRef.current?.toggleViewed(activeFile),
        x: () => activeFile && actionsRef.current?.toggleCollapsed(activeFile.path),
        X: () => toggleCollapseAll(),
        s: () => setViewMode('split'),
        u: () => setViewMode('unified'),
        t: () => setTheme(nextTheme),
        b: () => setSidebarOpen((value) => !value),
        a: () => setAgentOpen((value) => !value),
        '/': () => {
          setSidebarOpen(true);
          requestAnimationFrame(() => searchRef.current?.focus());
        },
        '?': () => setShowShortcuts((value) => !value),
      };
      const handler = handlers[event.key];
      if (!handler) return;
      event.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function createActions(): ReviewActions {
    const reload = () =>
      api
        .state(latest.current.target)
        .then((next) => setSession((previous) => mergeSession(previous, next)))
        .catch(() => undefined);
    const mutate = async <T,>(operation: Promise<T>) => {
      try {
        return await operation;
      } finally {
        await reload();
      }
    };
    return {
      createThread: (input) => mutate(api.createThread(latest.current.target, input)),
      reply: (threadId, body, reopen) => mutate(api.reply(latest.current.target, threadId, body, reopen)),
      setStatus: (threadId, status) => mutate(api.setStatus(latest.current.target, threadId, status)),
      editComment: (threadId, commentId, body) => mutate(api.editComment(latest.current.target, threadId, commentId, body)),
      deleteComment: (threadId, commentId) => mutate(api.deleteComment(latest.current.target, threadId, commentId)),
      loadFullFile: (file) => api.fullFile(latest.current.target, file),
      openInEditor: (path, line) => void api.openInEditor(latest.current.target, path, line),
      revealThread: (threadId) => revealThread(threadId),
      revealFileThreads: (path) => {
        const current = latest.current.session;
        const first = current && orderedOpenThreads(current).find((thread) => thread.filePath === path);
        if (first) revealThread(first.id);
      },
      toggleViewed: (file) => {
        const current = latest.current.session;
        if (!current) return;
        const markViewed = current.viewed[file.path] !== 'viewed';
        preserveScroll(file.path, markViewed, () =>
          flushSync(() => {
          setSession((previous) => {
            if (!previous) return previous;
            const viewed = { ...previous.viewed };
            if (markViewed) viewed[file.path] = 'viewed';
            else delete viewed[file.path];
            return { ...previous, viewed };
          });
          setCollapseOverrides(({ [file.path]: _removed, ...rest }) => rest);
          }),
        );
        api.setViewed(latest.current.target, file.path, file.hash, markViewed).catch(reload);
      },
      toggleCollapsed: (path) => {
        const { session: current, collapseOverrides: overrides } = latest.current;
        if (!current) return;
        const collapse = !(overrides[path] ?? current.viewed[path] === 'viewed');
        preserveScroll(path, collapse, () => flushSync(() => setCollapseOverrides((previous) => ({ ...previous, [path]: collapse }))));
      },
    };
  }

  function revealThread(threadId: string) {
    const current = latest.current.session;
    const thread = current?.threads.find((candidate) => candidate.id === threadId);
    if (!current || !thread) return;
    const index = orderedOpenThreads(current).findIndex((candidate) => candidate.id === threadId);
    setThreadCursor({ id: threadId, index: Math.max(index, 0) });
    const path = thread.filePath;
    if (path && current.files.some((file) => file.path === path)) {
      flushSync(() => setCollapseOverrides((previous) => (previous[path] === false ? previous : { ...previous, [path]: false })));
    }
    if (!scrollToThread(threadId)) requestAnimationFrame(() => scrollToThread(threadId));
  }

  function navigateThreads(direction: 1 | -1) {
    const { session: current, threadCursor: cursor, activePath: active } = latest.current;
    if (!current) return;
    const list = orderedOpenThreads(current);
    if (!list.length) return;
    let index: number;
    if (cursor) {
      const position = list.findIndex((thread) => thread.id === cursor.id);
      index = position === -1 ? (direction === 1 ? cursor.index : cursor.index - 1) : position + direction;
    } else {
      const activeIndex = current.files.findIndex((file) => file.path === active);
      const fileIndexOf = (thread: Thread) => current.files.findIndex((file) => file.path === thread.filePath);
      const ahead = list.findIndex((thread) => fileIndexOf(thread) >= activeIndex);
      index = direction === 1 ? Math.max(ahead, 0) : ahead > 0 ? ahead - 1 : list.length - 1;
    }
    revealThread(list[(index + list.length) % list.length].id);
  }

  function toggleCollapseAll() {
    const { session: current, collapseOverrides: overrides } = latest.current;
    if (!current) return;
    const anyExpanded = current.files.some((file) => !(overrides[file.path] ?? current.viewed[file.path] === 'viewed'));
    const anchor = latest.current.activePath;
    flushSync(() => setCollapseOverrides(Object.fromEntries(current.files.map((file) => [file.path, anyExpanded]))));
    if (anchor) scrollToFile(anchor, false);
  }

  function threadsForFile(path: string): Thread[] {
    const threads = session?.threads.filter((thread) => thread.filePath === path && thread.kind !== 'general') ?? [];
    const signature = threads.map((thread) => `${thread.id}:${thread.updatedAt}:${thread.status}`).join('|');
    const cached = threadCache.current.get(path);
    if (cached?.signature === signature) return cached.threads;
    threadCache.current.set(path, { signature, threads });
    return threads;
  }

  function changeTarget(next: string) {
    const params = new URLSearchParams(location.search);
    if (next === 'work') params.delete('target');
    else params.set('target', next);
    history.pushState(null, '', `?${params}`);
    restoredScroll.current = true;
    setCollapseOverrides({});
    setThreadCursor(null);
    setSession(null);
    setTarget(next);
    window.scrollTo({ top: 0 });
  }

  return (
    <ReviewContext.Provider value={contextValue}>
      <ThreadActionsContext.Provider value={actionsRef.current}>
      <TopBar
        session={session}
        target={target}
        viewMode={viewMode}
        theme={theme}
        sidebarOpen={sidebarOpen}
        openThreads={openThreads.length}
        threadPosition={cursorPosition}
        onTargetChange={changeTarget}
        onViewModeChange={setViewMode}
        onThemeChange={setTheme}
        onToggleSidebar={() => setSidebarOpen((value) => !value)}
        onShowShortcuts={() => setShowShortcuts(true)}
        agentOpen={agentOpen}
        onToggleAgent={() => setAgentOpen((value) => !value)}
        onPreviousThread={() => navigateThreads(-1)}
        onNextThread={() => navigateThreads(1)}
      />
      <div className="flex">
        {sidebarOpen && session && session.files.length > 0 && (
          <Sidebar files={files} viewed={session.viewed} openCounts={openCounts} activePath={activePath} searchRef={searchRef} onSelect={(path) => scrollToFile(path)} onSelectComments={(path) => actionsRef.current?.revealFileThreads(path)} />
        )}
        <main className="min-w-0 flex-1 px-5 pt-4">
          {error && <div className="mb-3 rounded-lg border border-deleted/30 bg-deleted/10 px-4 py-3 text-[13px] text-deleted">{error}</div>}
          {!session && !error && (
            <div className="flex h-[60vh] items-center justify-center text-fg-muted">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
          {session && (
            <div className="space-y-3">
              {(generalThreads.length > 0 || orphanThreads.length > 0 || generalComposer) && (
                <section className="space-y-2 rounded-xl border border-line bg-surface p-3 shadow-xs">
                  <h2 className="px-1 text-[12px] font-semibold tracking-wide text-fg-muted uppercase">Conversation</h2>
                  {generalThreads.map((thread) => (
                    <ThreadView key={thread.id} thread={thread} />
                  ))}
                  {orphanThreads.map((thread) => (
                    <ThreadView key={thread.id} thread={thread} label={`${thread.filePath} · not in this diff`} />
                  ))}
                  {generalComposer && (
                    <Composer
                      placeholder="Leave a comment on the whole change"
                      onCancel={() => setGeneralComposer(false)}
                      onSubmit={async (body) => {
                        await actionsRef.current!.createThread({ kind: 'general', body });
                        setGeneralComposer(false);
                      }}
                    />
                  )}
                </section>
              )}
              {files.length === 0 ? (
                <div className="flex h-[50vh] flex-col items-center justify-center gap-2 text-center">
                  <FileX2 className="size-8 text-fg-subtle" />
                  <p className="text-[15px] font-medium">No changes</p>
                  <p className="text-[13px] text-fg-muted">{session.target.description}. Pick another comparison in the top bar.</p>
                </div>
              ) : (
                <>
                  {!generalComposer && (
                    <div className="flex justify-end">
                      <Button variant="ghost" onClick={() => setGeneralComposer(true)}>
                        <MessageSquarePlus className="size-3.5" /> General comment
                      </Button>
                    </div>
                  )}
                  {files.map((file) => (
                    <FileCard
                      key={file.path}
                      file={file}
                      viewed={session.viewed[file.path]}
                      collapsed={collapseOverrides[file.path] ?? session.viewed[file.path] === 'viewed'}
                      viewMode={viewMode}
                      threads={threadsForFile(file.path)}
                    />
                  ))}
                </>
              )}
              <div className="h-[70vh]" />
            </div>
          )}
        </main>
        {agentOpen && (
          <AgentPanel
            onClose={() => setAgentOpen(false)}
            onGoto={(goto) => scrollToFile(goto.path)}
            context={
              session && activePath
                ? {
                    label: activePath.split('/').pop() ?? activePath,
                    prompt: `[revu] I'm reviewing ${activePath} (${session.target.label}, target "${session.target.key}") in revu.`,
                  }
                : null
            }
          />
        )}
      </div>
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
      </ThreadActionsContext.Provider>
    </ReviewContext.Provider>
  );
}

function useStableContext(target: string, session: SessionState | null, actions: ReviewActions): ReviewContextValue {
  const ref = useRef<ReviewContextValue | null>(null);
  const user = session?.user ?? { name: 'You', type: 'user' as const };
  if (!ref.current || ref.current.target !== target || ref.current.user.name !== user.name) ref.current = { target, user, actions };
  return ref.current;
}

function mergeSession(previous: SessionState | null, next: SessionState): SessionState {
  if (!previous || previous.target.key !== next.target.key) return next;
  const byPath = new Map(previous.files.map((file) => [file.path, file]));
  const files = next.files.map((file) => {
    const old = byPath.get(file.path);
    return old && old.hash === file.hash ? old : file;
  });
  return { ...next, files };
}

function initialViewMode(): ViewMode {
  const fromUrl = new URLSearchParams(location.search).get('view');
  if (fromUrl === 'split' || fromUrl === 'unified') return fromUrl;
  return (localStorage.getItem('revu-view') as ViewMode | null) ?? 'split';
}
