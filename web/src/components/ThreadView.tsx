import { Bot, Check, ChevronRight, CircleSlash, MoreHorizontal, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Comment, Thread } from '../../../src/shared/types.ts';
import { useThreadActions } from '../thread-actions.ts';
import { initials, relativeTime, splitSeverity, type Severity } from '../lib/format.ts';
import { Composer } from './Composer.tsx';
import { Markdown } from './Markdown.tsx';
import { Button, IconButton } from './ui.tsx';

const SEVERITY_STYLES: Record<Severity, string> = {
  'must-fix': 'bg-deleted/12 text-deleted ring-deleted/25',
  suggestion: 'bg-accent-soft text-accent ring-accent/25',
  question: 'bg-warn-soft text-warn ring-warn/25',
  nit: 'bg-surface-3 text-fg-muted ring-line-strong',
};

interface ThreadViewProps {
  thread: Thread;
  label?: React.ReactNode;
  outdated?: boolean;
}

export function ThreadView({ thread, label, outdated }: ThreadViewProps) {
  const actions = useThreadActions();
  const isOpen = thread.status === 'open';
  const [expanded, setExpanded] = useState(isOpen);
  const [replying, setReplying] = useState(false);
  const first = thread.comments[0];
  const { severity, body: firstBody } = splitSeverity(first?.body ?? '');

  if (!expanded) {
    return (
      <button
        type="button"
        data-thread-id={thread.id}
        onClick={() => setExpanded(true)}
        className="flex w-full items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left font-sans text-[12.5px] text-fg-muted shadow-xs hover:bg-surface-2"
      >
        <ChevronRight className="size-3.5 shrink-0" />
        <StatusPill status={thread.status} />
        {label && <span className="shrink-0 font-mono text-[11.5px] text-fg-subtle">{label}</span>}
        <span className="truncate">
          <span className="font-medium text-fg">{first?.author.name}</span> {firstBody.split('\n')[0]}
        </span>
        {thread.comments.length > 1 && <span className="ml-auto shrink-0 text-fg-subtle">{thread.comments.length} comments</span>}
      </button>
    );
  }

  return (
    <div data-thread-id={thread.id} className={`overflow-hidden rounded-lg border bg-surface font-sans shadow-sm ${isOpen ? 'border-line-strong' : 'border-line'}`}>
      {(label || !isOpen || outdated || severity) && (
        <div className="flex items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-1.5 text-[12px] text-fg-muted">
          {!isOpen && (
            <button type="button" onClick={() => setExpanded(false)} className="-ml-1 rounded p-0.5 hover:bg-surface-3" aria-label="Collapse">
              <ChevronRight className="size-3.5 rotate-90" />
            </button>
          )}
          {severity && <span className={`rounded-full px-2 py-px text-[11px] font-semibold ring-1 ring-inset ${SEVERITY_STYLES[severity]}`}>{severity}</span>}
          {label && <span className="font-mono text-[11.5px]">{label}</span>}
          {outdated && <span className="rounded-full bg-warn-soft px-2 py-px text-[11px] font-medium text-warn">Outdated</span>}
          <span className="ml-auto">{!isOpen && <StatusPill status={thread.status} />}</span>
        </div>
      )}
      <div className="divide-y divide-line">
        {thread.comments.map((comment, index) => (
          <CommentItem key={comment.id} thread={thread} comment={comment} body={index === 0 ? firstBody : comment.body} />
        ))}
      </div>
      <div className="border-t border-line bg-surface-2/40 px-3 py-2">
        {replying ? (
          <Composer
            placeholder="Reply…"
            submitLabel={isOpen ? 'Reply' : 'Reply & reopen'}
            onCancel={() => setReplying(false)}
            onSubmit={async (body) => {
              await actions.reply(thread.id, body, !isOpen);
              setReplying(false);
            }}
            extraActions={(body, reset) =>
              isOpen && body.trim() ? (
                <Button
                  onClick={async () => {
                    await actions.reply(thread.id, body.trim());
                    await actions.setStatus(thread.id, 'resolved');
                    reset();
                    setReplying(false);
                  }}
                >
                  Reply & resolve
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReplying(true)}
              className="h-7 flex-1 rounded-md border border-line bg-surface px-2.5 text-left text-[12.5px] text-fg-subtle hover:border-line-strong"
            >
              Reply…
            </button>
            {isOpen ? (
              <>
                <Button onClick={() => void actions.setStatus(thread.id, 'resolved')}>
                  <Check className="size-3.5 text-ok" /> Resolve
                </Button>
                <Button variant="ghost" onClick={() => void actions.setStatus(thread.id, 'dismissed')} title="Won't fix">
                  <CircleSlash className="size-3.5" /> Dismiss
                </Button>
              </>
            ) : (
              <Button onClick={() => void actions.setStatus(thread.id, 'open')}>
                <RotateCcw className="size-3.5" /> Reopen
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function CommentItem({ thread, comment, body }: { thread: Thread; comment: Comment; body: string }) {
  const actions = useThreadActions();
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const isAgent = comment.author.type === 'agent';

  return (
    <div className="group px-3 py-2.5">
      <div className="mb-1 flex items-center gap-2">
        <span
          className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold ${isAgent ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg-muted'}`}
        >
          {isAgent ? <Bot className="size-3" /> : initials(comment.author.name)}
        </span>
        <span className="text-[12.5px] font-semibold text-fg">{comment.author.name}</span>
        {isAgent && <span className="rounded bg-accent-soft px-1.5 text-[10.5px] font-medium text-accent">agent</span>}
        <span className="text-[12px] text-fg-subtle" title={new Date(comment.createdAt).toLocaleString()}>
          {relativeTime(comment.createdAt)}
          {comment.updatedAt !== comment.createdAt && ' · edited'}
        </span>
        <div className="relative ml-auto opacity-0 transition-opacity group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100">
          <IconButton label="More" className="size-6" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
            <MoreHorizontal className="size-3.5" />
          </IconButton>
          {menuOpen && (
            <div className="absolute right-0 z-20 mt-1 w-36 rounded-lg border border-line bg-surface p-1 shadow-lg" onMouseLeave={() => setMenuOpen(false)}>
              <MenuItem
                onClick={() => {
                  setEditing(true);
                  setMenuOpen(false);
                }}
              >
                <Pencil className="size-3.5" /> Edit
              </MenuItem>
              <MenuItem
                danger
                onClick={() => {
                  setMenuOpen(false);
                  if (confirm(thread.comments.length === 1 ? 'Delete this thread?' : 'Delete this comment?')) void actions.deleteComment(thread.id, comment.id);
                }}
              >
                <Trash2 className="size-3.5" /> Delete
              </MenuItem>
            </div>
          )}
        </div>
      </div>
      <div className="pl-7">
        {editing ? (
          <Composer
            initialValue={comment.body}
            submitLabel="Save"
            onCancel={() => setEditing(false)}
            onSubmit={async (value) => {
              await actions.editComment(thread.id, comment.id, value);
              setEditing(false);
            }}
          />
        ) : (
          <Markdown>{body}</Markdown>
        )}
      </div>
    </div>
  );
}

function MenuItem({ children, danger, onClick }: { children: React.ReactNode; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-surface-2 ${danger ? 'text-deleted' : 'text-fg'}`}
    >
      {children}
    </button>
  );
}

function StatusPill({ status }: { status: Thread['status'] }) {
  if (status === 'open') return <span className="rounded-full bg-accent-soft px-2 py-px text-[11px] font-medium text-accent">Open</span>;
  if (status === 'resolved')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-px text-[11px] font-medium text-ok">
        <Check className="size-3" /> Resolved
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface-3 px-2 py-px text-[11px] font-medium text-fg-muted">
      <CircleSlash className="size-3" /> Dismissed
    </span>
  );
}
