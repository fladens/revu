import { Bot, ChevronRight, CircleAlert, Loader2, Paperclip, Send, Square, Wrench, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AgentEvent, AgentSession, AgentState, ChatItem } from '../../../src/shared/agent.ts';
import { api } from '../lib/api.ts';
import { toolSummary } from '../lib/agent-format.ts';
import { Markdown, type GotoTarget } from './Markdown.tsx';
import { IconButton } from './ui.tsx';

export interface AgentContext {
  label: string;
  prompt: string;
}

interface AgentPanelProps {
  context: AgentContext | null;
  onClose: () => void;
  onGoto?: (target: GotoTarget) => void;
}

const SESSION_POLL_MS = 5000;
const DEFAULT_WIDTH = 440;
const MIN_WIDTH = 320;
const MIN_MAIN_WIDTH = 480;

export function AgentPanel({ context, onClose, onGoto }: AgentPanelProps) {
  const [sessions, setSessions] = useState<AgentSession[] | null>(null);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [state, setState] = useState<AgentState | null>(null);
  const [draft, setDraft] = useState('');
  const [attach, setAttach] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const [width, setWidth] = useState(() => clampWidth(Number(localStorage.getItem('revu-agent-width')) || DEFAULT_WIDTH));
  const [resizing, setResizing] = useState(false);

  const session = sessions?.find((candidate) => candidate.pid === selectedPid) ?? sessions?.[0] ?? null;
  const pid = session?.pid ?? null;

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .agents()
        .then((next) => !cancelled && setSessions(next))
        .catch(() => !cancelled && setSessions([]));
    load();
    const timer = setInterval(load, SESSION_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    setAttach(true);
  }, [context?.label]);

  useEffect(() => {
    localStorage.setItem('revu-agent-width', String(width));
  }, [width]);

  useEffect(() => {
    const onResize = () => setWidth((current) => clampWidth(current));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  function startResize(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const handle = event.currentTarget;
    const startX = event.clientX;
    const startWidth = width;
    handle.setPointerCapture(event.pointerId);
    setResizing(true);
    const onMove = (move: PointerEvent) => setWidth(clampWidth(startWidth + startX - move.clientX));
    const onUp = () => {
      setResizing(false);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  }

  useEffect(() => {
    if (pid === null) return;
    let cancelled = false;
    const loadTranscript = () =>
      api
        .agentTranscript(pid)
        .then(({ items: next }) => {
          if (cancelled) return;
          stickToBottom.current = true;
          setItems(next);
        })
        .catch((cause: unknown) => !cancelled && setError(cause instanceof Error ? cause.message : String(cause)));
    setItems([]);
    setState(null);
    loadTranscript();
    const source = new EventSource(`/api/agents/${pid}/events`);
    source.onmessage = (message) => {
      const event = JSON.parse(message.data as string) as AgentEvent;
      if (event.type === 'state') setState(event.state);
      else if (event.type === 'reset') loadTranscript();
      else if (event.type === 'item') setItems((current) => upsert(current, event.item));
      else if (event.type === 'delta') setItems((current) => applyDelta(current, event));
    };
    return () => {
      cancelled = true;
      source.close();
    };
  }, [pid]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [items, state]);

  async function send() {
    if (!pid || !draft.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const text = attach && context ? `${context.prompt}\n\n${draft.trim()}` : draft.trim();
      await api.agentPrompt(pid, text);
      setDraft('');
      stickToBottom.current = true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  }

  const toolResults = new Map(items.flatMap((item) => (item.role === 'tool' ? [[item.toolCallId, item] as const] : [])));
  const running = new Set(state?.runningTools.map((tool) => tool.id));
  const busy = state ? !state.idle : false;

  return (
    <aside style={{ width }} className="sticky top-[var(--topbar-h)] flex h-[calc(100vh-var(--topbar-h))] shrink-0 flex-col border-l border-line bg-surface">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize agent panel"
        title="Drag to resize · double-click to reset"
        onPointerDown={startResize}
        onDoubleClick={() => setWidth(clampWidth(DEFAULT_WIDTH))}
        className="group absolute inset-y-0 -left-1.5 z-20 w-3 cursor-col-resize touch-none"
      >
        <div className={`mx-auto h-full w-0.5 transition-colors ${resizing ? 'bg-accent' : 'group-hover:bg-accent/60'}`} />
      </div>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
        <Bot className="size-4 text-accent" />
        {sessions && sessions.length > 1 ? (
          <select
            value={pid ?? ''}
            onChange={(event) => setSelectedPid(Number(event.target.value))}
            className="h-7 min-w-0 flex-1 truncate rounded-md border border-line bg-surface-2 px-2 text-[12.5px] outline-none"
          >
            {sessions.map((candidate) => (
              <option key={candidate.pid} value={candidate.pid}>
                {sessionLabel(candidate)}
              </option>
            ))}
          </select>
        ) : (
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{session ? sessionLabel(session) : 'Agent'}</span>
        )}
        {session && <StatusDot state={state} />}
        <IconButton label="Close panel (a)" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>

      {sessions === null ? (
        <div className="flex flex-1 items-center justify-center text-fg-muted">
          <Loader2 className="size-4 animate-spin" />
        </div>
      ) : !session ? (
        <EmptyState />
      ) : (
        <>
          <div
            ref={scroller}
            onScroll={(event) => {
              const element = event.currentTarget;
              stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
            }}
            className="scrollbar-thin flex-1 space-y-3 overflow-y-auto px-3 py-3"
          >
            {items.length === 0 && <p className="py-8 text-center text-[12.5px] text-fg-subtle">No messages in this session yet.</p>}
            {items.map((item) => (
              <ChatMessage key={item.id} item={item} toolResults={toolResults} running={running} onGoto={onGoto} />
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-[12px] text-fg-muted">
                <Loader2 className="size-3.5 animate-spin" />
                {state?.runningTools.length ? `Running ${state.runningTools.map((tool) => tool.name).join(', ')}…` : 'Working…'}
              </div>
            )}
          </div>

          {state?.waitingForUser && (
            <div className="flex items-center gap-2 border-t border-warn/30 bg-warn-soft px-3 py-2 text-[12px] text-warn">
              <CircleAlert className="size-3.5 shrink-0" /> The agent is waiting for your answer in the terminal.
            </div>
          )}

          <div className="shrink-0 border-t border-line p-3">
            {context && attach && (
              <div className="mb-2 flex items-center gap-1.5">
                <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-accent-soft px-2 py-1 text-[11.5px] font-medium text-accent">
                  <Paperclip className="size-3 shrink-0" />
                  <span className="truncate">{context.label}</span>
                  <button type="button" aria-label="Remove context" onClick={() => setAttach(false)} className="ml-0.5 rounded hover:bg-accent/15">
                    <X className="size-3" />
                  </button>
                </span>
              </div>
            )}
            {context && !attach && (
              <button type="button" onClick={() => setAttach(true)} className="mb-2 inline-flex items-center gap-1 text-[11.5px] text-fg-subtle hover:text-fg">
                <Paperclip className="size-3" /> Attach {context.label}
              </button>
            )}
            <div className="rounded-lg border border-line bg-surface-2/60 focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent-soft">
              <textarea
                value={draft}
                rows={3}
                placeholder={busy ? 'Queue a follow-up…' : 'Message the agent…'}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void send();
                  }
                  event.stopPropagation();
                }}
                className="block max-h-60 w-full resize-none bg-transparent px-3 py-2 text-[13px] outline-none placeholder:text-fg-subtle"
              />
              <div className="flex items-center gap-2 px-2 pb-2">
                <span className="text-[11px] text-fg-subtle">{error ? <span className="text-deleted">{error}</span> : '↵ send · ⇧↵ newline'}</span>
                <div className="ml-auto flex items-center gap-1">
                  {busy && (
                    <IconButton label="Stop" onClick={() => void api.agentAbort(pid!)}>
                      <Square className="size-3.5 fill-current" />
                    </IconButton>
                  )}
                  <button
                    type="button"
                    disabled={!draft.trim() || sending}
                    onClick={() => void send()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md bg-accent px-2.5 text-[12px] font-medium text-accent-fg disabled:opacity-40"
                  >
                    <Send className="size-3.5" /> {busy ? 'Queue' : 'Send'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function ChatMessage({
  item,
  toolResults,
  running,
  onGoto,
}: {
  item: ChatItem;
  toolResults: Map<string, Extract<ChatItem, { role: 'tool' }>>;
  running: Set<string>;
  onGoto?: (target: GotoTarget) => void;
}) {
  if (item.role === 'tool') return null;
  if (item.role === 'user') {
    const [, context, text] = /^(\[revu\][^\n]*)\n\n([\s\S]*)$/.exec(item.text) ?? [null, null, item.text];
    return (
      <div className="ml-8 rounded-xl rounded-tr-sm bg-accent-soft px-3 py-2 text-[13px] whitespace-pre-wrap text-fg">
        {context && (
          <span title={context} className="mb-1 flex items-center gap-1 truncate text-[11px] text-accent">
            <Paperclip className="size-3 shrink-0" />
            <span className="truncate">{context.replace(/^\[revu\]\s*/, '')}</span>
          </span>
        )}
        {text}
      </div>
    );
  }
  if (item.role === 'note') return <div className="text-[12px] text-fg-subtle">{item.text}</div>;
  return (
    <div className="space-y-1.5">
      {item.thinking.trim() && (
        <details className="group text-[12px] text-fg-subtle">
          <summary className="flex cursor-pointer list-none items-center gap-1 hover:text-fg-muted">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" /> Thinking
          </summary>
          <p className="mt-1 border-l-2 border-line pl-2 whitespace-pre-wrap">{item.thinking}</p>
        </details>
      )}
      {item.text.trim() && <Markdown onGoto={onGoto}>{item.text}</Markdown>}
      {item.toolCalls.map((call) => {
        const result = toolResults.get(call.id);
        return (
          <details key={call.id} className="group rounded-md border border-line bg-surface-2/50 text-[12px]">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2 py-1 text-fg-muted">
              {running.has(call.id) ? <Loader2 className="size-3 shrink-0 animate-spin" /> : <Wrench className={`size-3 shrink-0 ${result?.isError ? 'text-deleted' : ''}`} />}
              <span className="font-medium text-fg">{call.name}</span>
              <span className="truncate font-mono text-[11px]">{toolSummary(call.name, call.args)}</span>
            </summary>
            <div className="space-y-1.5 border-t border-line px-2 py-1.5">
              <pre className="max-h-48 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-fg-muted">{JSON.stringify(call.args, null, 2)}</pre>
              {result && (
                <pre className={`max-h-64 overflow-auto border-t border-line pt-1.5 font-mono text-[11px] whitespace-pre-wrap ${result.isError ? 'text-deleted' : 'text-fg-muted'}`}>
                  {result.output || '(no output)'}
                </pre>
              )}
            </div>
          </details>
        );
      })}
      {item.error && <div className="text-[12px] text-deleted">{item.error}</div>}
    </div>
  );
}

function StatusDot({ state }: { state: AgentState | null }) {
  const label = !state ? 'Connecting' : state.waitingForUser ? 'Waiting for you' : state.idle ? 'Idle' : 'Working';
  const color = !state ? 'bg-fg-subtle' : state.waitingForUser ? 'bg-warn' : state.idle ? 'bg-ok' : 'bg-accent animate-pulse';
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-fg-muted">
      <span className={`size-2 rounded-full ${color}`} />
      {label}
    </span>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <Bot className="size-7 text-fg-subtle" />
      <p className="text-[13.5px] font-medium">No agent session in this worktree</p>
      <p className="text-[12.5px] leading-relaxed text-fg-muted">
        Start <code className="rounded bg-surface-3 px-1 font-mono">pi</code> in this worktree with the revu package installed:
      </p>
      <code className="rounded-md bg-surface-2 px-2 py-1 font-mono text-[11.5px] text-fg-muted">pi install git:github.com/fladens/revu</code>
      <p className="text-[12px] text-fg-subtle">Already running? Use /reload in pi.</p>
    </div>
  );
}

function clampWidth(width: number): number {
  const max = Math.max(MIN_WIDTH, window.innerWidth - MIN_MAIN_WIDTH);
  return Math.round(Math.min(Math.max(width, MIN_WIDTH), max));
}

function sessionLabel(session: AgentSession): string {
  return `${session.agent}${session.sessionName ? ` · ${session.sessionName}` : ''} · ${session.pid}`;
}

function upsert(items: ChatItem[], item: ChatItem): ChatItem[] {
  const index = items.findIndex((candidate) => candidate.id === item.id);
  if (index === -1) return [...items, item];
  const next = items.slice();
  next[index] = item;
  return next;
}

function applyDelta(items: ChatItem[], event: Extract<AgentEvent, { type: 'delta' }>): ChatItem[] {
  const index = items.findIndex((candidate) => candidate.id === event.id);
  const existing = index === -1 ? null : items[index];
  const base: Extract<ChatItem, { role: 'assistant' }> =
    existing?.role === 'assistant'
      ? existing
      : { id: event.id, role: 'assistant', timestamp: Date.now(), text: '', thinking: '', toolCalls: [], error: null, streaming: true };
  const updated = event.kind === 'text' ? { ...base, text: base.text + event.text } : { ...base, thinking: base.thinking + event.text };
  if (index === -1) return [...items, updated];
  const next = items.slice();
  next[index] = updated;
  return next;
}
