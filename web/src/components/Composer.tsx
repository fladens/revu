import { useEffect, useRef, useState } from 'react';
import { revealIfNeeded } from '../lib/scroll.ts';
import { Button } from './ui.tsx';

interface ComposerProps {
  placeholder?: string;
  submitLabel?: string;
  initialValue?: string;
  autoFocus?: boolean;
  onSubmit: (body: string) => Promise<unknown>;
  onCancel?: () => void;
  extraActions?: (body: string, reset: () => void) => React.ReactNode;
}

export function Composer({ placeholder = 'Leave a comment', submitLabel = 'Comment', initialValue = '', autoFocus = true, onSubmit, onCancel, extraActions }: ComposerProps) {
  const [body, setBody] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!autoFocus || !textarea.current) return;
    textarea.current.focus({ preventScroll: true });
    textarea.current.setSelectionRange(textarea.current.value.length, textarea.current.value.length);
    requestAnimationFrame(() => container.current && revealIfNeeded(container.current));
  }, [autoFocus]);

  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 480)}px`;
  }, [body]);

  async function submit() {
    if (!body.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(body.trim());
      setBody('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div ref={container} className="rounded-lg border border-line bg-surface shadow-xs focus-within:border-accent/60 focus-within:ring-3 focus-within:ring-accent-soft">
      <textarea
        ref={textarea}
        value={body}
        rows={3}
        placeholder={placeholder}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit();
          } else if (event.key === 'Escape' && onCancel) {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        className="block w-full resize-none bg-transparent px-3 py-2.5 font-sans text-[13.5px] leading-relaxed text-fg outline-none placeholder:text-fg-subtle"
      />
      <div className="flex items-center gap-2 border-t border-line px-2 py-1.5">
        <span className="pl-1 text-[11.5px] text-fg-subtle">{error ? <span className="text-deleted">{error}</span> : 'Markdown · ⌘↵ to submit'}</span>
        <div className="ml-auto flex items-center gap-1.5">
          {extraActions?.(body, () => setBody(''))}
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button variant="primary" disabled={!body.trim() || submitting} onClick={() => void submit()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
