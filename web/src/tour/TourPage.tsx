import { ArrowLeft, Bot, ChevronLeft, ChevronRight, Focus, Loader2, MessageSquare, Monitor, Moon, PanelLeft, Route, ScrollText, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Thread, TourView } from '../../../src/shared/types.ts';
import { AgentPanel } from '../components/AgentPanel.tsx';
import { Markdown, type GotoTarget } from '../components/Markdown.tsx';
import { WorktreeSwitcher } from '../components/WorktreeSwitcher.tsx';
import { IconButton, Kbd } from '../components/ui.tsx';
import { api, subscribe } from '../lib/api.ts';
import { isTyping } from '../lib/format.ts';
import { topOffset } from '../lib/scroll.ts';
import { nextTheme, useTheme } from '../lib/theme.ts';
import { ThreadActionsContext, type ThreadActions } from '../thread-actions.ts';
import { StepComments } from './StepComments.tsx';
import { TourStepCard } from './TourStepCard.tsx';

type TourMode = 'document' | 'focus';

export function TourPage({ tourId }: { tourId: string }) {
  const [theme, setTheme] = useTheme();
  const [view, setView] = useState<TourView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<TourMode>(() => (localStorage.getItem('revu-tour-mode') as TourMode | null) ?? 'document');
  const [active, setActive] = useState(() => Number(/^#step-(\d+)$/.exec(location.hash)?.[1] ?? 0));
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('revu-sidebar') !== 'closed');
  const [composerFor, setComposerFor] = useState<string | null>(null);
  const [agentOpen, setAgentOpen] = useState(() => localStorage.getItem('revu-agent') === 'open');
  const restored = useRef(false);
  const reloadRef = useRef<() => Promise<unknown>>(() => Promise.resolve());
  const latest = useRef({ view, mode, active });
  latest.current = { view, mode, active };

  const targetKey = view?.tour.targetKey;
  const steps = view?.tour.steps ?? [];
  const total = steps.length + 1;

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .tour(tourId)
        .then((next) => {
          if (cancelled) return;
          setView(next);
          setError(null);
        })
        .catch((cause: unknown) => !cancelled && setError(cause instanceof Error ? cause.message : String(cause)));
    reloadRef.current = load;
    load();
    if (!targetKey) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe(
      targetKey,
      () => {
        clearTimeout(timer);
        timer = setTimeout(load, 150);
      },
      tourId,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [tourId, targetKey]);

  useEffect(() => {
    localStorage.setItem('revu-tour-mode', mode);
  }, [mode]);

  useEffect(() => {
    localStorage.setItem('revu-agent', agentOpen ? 'open' : 'closed');
  }, [agentOpen]);

  useEffect(() => {
    document.title = view ? `${view.tour.title} · tour · revu` : 'revu tour';
  }, [view]);

  useEffect(() => {
    history.replaceState(null, '', `${location.search}#step-${active}`);
  }, [active]);

  useEffect(() => {
    if (!view || restored.current) return;
    restored.current = true;
    if (mode === 'document' && active > 0) requestAnimationFrame(() => scrollToStep(active));
  }, [view]);

  useEffect(() => {
    if (mode !== 'document') return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const sections = document.querySelectorAll<HTMLElement>('[data-step]');
        let current = 0;
        for (const section of sections) {
          if (section.getBoundingClientRect().top <= topOffset() + 120) current = Number(section.dataset.step);
          else break;
        }
        if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4 && sections.length) current = Number(sections[sections.length - 1].dataset.step);
        if (current !== latest.current.active) setActive(current);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [mode]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event)) return;
      const handlers: Record<string, () => void> = {
        j: () => go(latest.current.active + 1),
        ArrowRight: () => go(latest.current.active + 1),
        k: () => go(latest.current.active - 1),
        ArrowLeft: () => go(latest.current.active - 1),
        f: () => switchMode(latest.current.mode === 'focus' ? 'document' : 'focus'),
        c: () => {
          const { view: current, active: index } = latest.current;
          setComposerFor(index === 0 ? 'intro' : (current?.tour.steps[index - 1]?.id ?? null));
        },
        t: () => setTheme(nextTheme),
        b: () => setSidebarOpen((value) => !value),
        a: () => setAgentOpen((value) => !value),
      };
      const handler = handlers[event.key];
      if (!handler) return;
      event.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function go(index: number) {
    const count = (latest.current.view?.tour.steps.length ?? 0) + 1;
    const next = Math.min(Math.max(index, 0), count - 1);
    setActive(next);
    if (latest.current.mode === 'document') scrollToStep(next);
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function switchMode(next: TourMode) {
    const current = latest.current.active;
    setMode(next);
    requestAnimationFrame(() => (next === 'document' ? scrollToStep(current) : window.scrollTo({ top: 0, behavior: 'instant' })));
  }

  function handleGoto(target: GotoTarget) {
    const index = steps.findIndex(
      (step) =>
        step.filePath === target.path &&
        (target.startLine === null || (step.startLine !== null && step.endLine !== null && target.startLine <= step.endLine && (target.endLine ?? target.startLine) >= step.startLine)),
    );
    if (index !== -1) go(index + 1);
    else openInEditor(target.path, target.startLine ?? undefined);
  }

  function agentContext() {
    if (!view) return null;
    const tourRef = `tour "${view.tour.title}" (id ${view.tour.id})`;
    if (active === 0) return { label: `Tour: ${view.tour.title}`, prompt: `[revu] About ${tourRef}. Tour comments: \`revu agent tour comments ${view.tour.id}\`.` };
    const step = steps[active - 1];
    if (!step) return null;
    const location = step.filePath ? ` — ${step.filePath}:${step.startLine}-${step.endLine}` : '';
    return {
      label: `Step ${active}: ${step.title}`,
      prompt: `[revu] About ${tourRef}, step ${active} "${step.title}"${location}. Tour comments: \`revu agent tour comments ${view.tour.id}\`.`,
    };
  }

  function openInEditor(path: string, line?: number) {
    void api.openInEditor(targetKey ?? 'work', path, line);
  }

  function reviewUrl(path: string) {
    const params = new URLSearchParams();
    if (targetKey && targetKey !== 'work') params.set('target', targetKey);
    return `/?${params}#${encodeURIComponent(path)}`;
  }

  const threadActionsRef = useRef<ThreadActions | null>(null);
  threadActionsRef.current ??= createThreadActions();
  const threadsByStep = new Map<string, Thread[]>();
  for (const thread of view?.tour.threads ?? []) {
    const key = thread.stepId ?? 'intro';
    threadsByStep.set(key, [...(threadsByStep.get(key) ?? []), thread]);
  }
  const openCount = (stepId: string) => (threadsByStep.get(stepId) ?? []).filter((thread) => thread.status === 'open').length;

  function createThreadActions(): ThreadActions {
    const threads = api.tourThreads(tourId);
    const mutate = async <T,>(operation: Promise<T>) => {
      try {
        return await operation;
      } finally {
        await reloadRef.current();
      }
    };
    return {
      reply: (threadId, body, reopen) => mutate(threads.reply(threadId, body, reopen)),
      setStatus: (threadId, status) => mutate(threads.setStatus(threadId, status)),
      editComment: (threadId, commentId, body) => mutate(threads.editComment(threadId, commentId, body)),
      deleteComment: (threadId, commentId) => mutate(threads.deleteComment(threadId, commentId)),
    };
  }

  function stepComments(stepId: string) {
    return (
      <StepComments
        threads={threadsByStep.get(stepId) ?? []}
        composing={composerFor === stepId}
        onCompose={(open) => setComposerFor(open ? stepId : null)}
        onCreate={async (body) => {
          await api.tourThreads(tourId).create(stepId, body);
          await reloadRef.current();
        }}
      />
    );
  }

  const ThemeIcon = theme === 'system' ? Monitor : theme === 'light' ? Sun : Moon;
  const backParams = new URLSearchParams();
  if (targetKey && targetKey !== 'work') backParams.set('target', targetKey);
  const context = mode === 'focus' ? 8 : 3;

  const intro = view && (
    <article id="step-0" data-step={0} className="scroll-mt-[calc(var(--topbar-h)+16px)] rounded-xl border border-line bg-surface px-6 py-5 shadow-xs">
      <div className="mb-3 flex items-center gap-2 text-[12px] font-medium text-accent">
        <Route className="size-3.5" /> Tour · {steps.length} steps · {view.target.label}
      </div>
      <h1 className="mb-3 text-[22px] font-semibold tracking-tight">{view.tour.title}</h1>
      {view.tour.body.trim() ? <Markdown onGoto={handleGoto}>{view.tour.body}</Markdown> : null}
      <div className="-mx-6 mt-4 -mb-5">{stepComments('intro')}</div>
    </article>
  );

  const renderStep = (index: number) => {
    const step = steps[index];
    return (
      <TourStepCard
        key={step.id}
        step={step}
        number={index + 1}
        source={step.filePath ? view?.files[step.filePath] : undefined}
        context={context}
        active={mode === 'document' && active === index + 1}
        onGoto={handleGoto}
        onOpenInEditor={openInEditor}
        reviewUrl={reviewUrl}
        footer={stepComments(step.id)}
      />
    );
  };

  return (
    <ThreadActionsContext.Provider value={threadActionsRef.current}>
      <header className="sticky top-0 z-30 flex h-[var(--topbar-h)] items-center gap-3 border-b border-line bg-surface/95 px-3 backdrop-blur-md">
        <IconButton label="Toggle sidebar (b)" active={sidebarOpen} onClick={() => setSidebarOpen((value) => !value)}>
          <PanelLeft className="size-4" />
        </IconButton>
        <a href={`/?${backParams}`} className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg">
          <ArrowLeft className="size-3.5" /> Review
        </a>
        {view && (
          <>
            <span className="text-fg-subtle">/</span>
            <WorktreeSwitcher repoName={view.repo.name} branch={view.repo.branch} />
          </>
        )}
        <span className="text-fg-subtle">/</span>
        <Route className="size-4 shrink-0 text-accent" />
        <span className="truncate text-[13.5px] font-semibold">{view?.tour.title ?? 'Tour'}</span>
        {view?.tour.status === 'draft' && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-[11.5px] font-medium text-warn">
            <Loader2 className="size-3 animate-spin" /> Being written…
          </span>
        )}
        <div className="ml-auto flex items-center gap-3">
          {view && (
            <div className="flex items-center gap-1">
              <IconButton label="Previous step (k)" onClick={() => go(active - 1)} disabled={active === 0}>
                <ChevronLeft className="size-4" />
              </IconButton>
              <span className="min-w-16 text-center font-mono text-[12px] text-fg-muted">
                {active === 0 ? 'Intro' : `${active} / ${steps.length}`}
              </span>
              <IconButton label="Next step (j)" onClick={() => go(active + 1)} disabled={active >= total - 1}>
                <ChevronRight className="size-4" />
              </IconButton>
            </div>
          )}
          <div className="flex rounded-lg border border-line bg-surface-2 p-0.5">
            <ModeButton active={mode === 'document'} label="Document (f)" onClick={() => switchMode('document')}>
              <ScrollText className="size-3.5" /> Document
            </ModeButton>
            <ModeButton active={mode === 'focus'} label="Focus (f)" onClick={() => switchMode('focus')}>
              <Focus className="size-3.5" /> Focus
            </ModeButton>
          </div>
          <IconButton label={`Theme: ${theme} (t)`} onClick={() => setTheme(nextTheme(theme))}>
            <ThemeIcon className="size-4" />
          </IconButton>
          <IconButton label="Agent panel (a)" active={agentOpen} onClick={() => setAgentOpen((value) => !value)}>
            <Bot className="size-4" />
          </IconButton>
        </div>
      </header>
      {mode === 'focus' && view && (
        <div className="fixed top-[var(--topbar-h)] right-0 left-0 z-20 h-0.5 bg-surface-3">
          <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${(active / Math.max(total - 1, 1)) * 100}%` }} />
        </div>
      )}
      <div className="flex">
        {sidebarOpen && view && (
          <aside className="sticky top-[var(--topbar-h)] h-[calc(100vh-var(--topbar-h))] w-[300px] shrink-0 overflow-y-auto border-r border-line bg-surface p-2 scrollbar-thin">
            <StepLink index={0} active={active === 0} title="Introduction" comments={openCount('intro')} onClick={() => go(0)} />
            {steps.map((step, index) => (
              <StepLink
                key={step.id}
                index={index + 1}
                active={active === index + 1}
                title={step.title}
                subtitle={step.filePath ? `${step.filePath.split('/').pop()}:${step.startLine}` : 'Note'}
                comments={openCount(step.id)}
                onClick={() => go(index + 1)}
              />
            ))}
          </aside>
        )}
        <main className="min-w-0 flex-1 px-6 pt-5">
          {error && <div className="mb-3 rounded-lg border border-deleted/30 bg-deleted/10 px-4 py-3 text-[13px] text-deleted">{error}</div>}
          {!view && !error && (
            <div className="flex h-[60vh] items-center justify-center text-fg-muted">
              <Loader2 className="size-5 animate-spin" />
            </div>
          )}
          {view && mode === 'document' && (
            <div className="mx-auto max-w-5xl space-y-5">
              {intro}
              {steps.map((_, index) => renderStep(index))}
              <div className="h-[60vh]" />
            </div>
          )}
          {view && mode === 'focus' && (
            <div className="mx-auto max-w-5xl pb-16">
              {active === 0 ? intro : renderStep(active - 1)}
              <div className="mt-5 flex items-center justify-between">
                <button
                  type="button"
                  disabled={active === 0}
                  onClick={() => go(active - 1)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] font-medium shadow-xs hover:bg-surface-2 disabled:opacity-40"
                >
                  <ChevronLeft className="size-4" /> {active > 1 ? steps[active - 2].title : active === 1 ? 'Introduction' : 'Previous'}
                </button>
                <span className="hidden items-center gap-1.5 text-[12px] text-fg-subtle sm:flex">
                  <Kbd>←</Kbd> <Kbd>→</Kbd> to navigate
                </span>
                <button
                  type="button"
                  disabled={active >= total - 1}
                  onClick={() => go(active + 1)}
                  className="inline-flex h-9 max-w-[45%] items-center gap-1.5 rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-fg shadow-sm hover:brightness-110 disabled:opacity-40"
                >
                  <span className="truncate">{active < total - 1 ? steps[active].title : 'Done'}</span> <ChevronRight className="size-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </main>
        {agentOpen && view && <AgentPanel onClose={() => setAgentOpen(false)} onGoto={handleGoto} context={agentContext()} />}
      </div>
    </ThreadActionsContext.Provider>
  );
}

function scrollToStep(index: number) {
  const element = document.getElementById(`step-${index}`);
  if (!element) return;
  window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - topOffset() - 16, behavior: 'instant' });
}

function ModeButton({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={`inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium transition-colors ${active ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'}`}
    >
      {children}
    </button>
  );
}

function StepLink({ index, active, title, subtitle, comments, onClick }: { index: number; active: boolean; title: string; subtitle?: string; comments: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left ${active ? 'bg-accent-soft' : 'hover:bg-surface-2'}`}
    >
      <span
        className={`mt-px flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-semibold ${active ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg-muted'}`}
      >
        {index}
      </span>
      <span className="min-w-0">
        <span className={`block text-[12.5px] leading-snug ${active ? 'font-medium text-fg' : 'text-fg-muted'}`}>{title}</span>
        {subtitle && <span className="block truncate font-mono text-[11px] text-fg-subtle">{subtitle}</span>}
      </span>
      {comments > 0 && (
        <span className="ml-auto flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-accent">
          <MessageSquare className="size-3" />
          {comments}
        </span>
      )}
    </button>
  );
}
