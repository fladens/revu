import { ExternalLink, FileDiff, GitCompareArrows, TriangleAlert } from 'lucide-react';
import { linesInRange } from '../../../src/shared/tour-lines.ts';
import type { TourFileSource, TourStep } from '../../../src/shared/types.ts';
import { Markdown, type GotoTarget } from '../components/Markdown.tsx';
import { IconButton } from '../components/ui.tsx';
import { CodeExcerpt } from './CodeExcerpt.tsx';

interface TourStepCardProps {
  step: TourStep;
  number: number;
  source: TourFileSource | undefined;
  context: number;
  active: boolean;
  onGoto: (target: GotoTarget) => void;
  onOpenInEditor: (path: string, line?: number) => void;
  reviewUrl: (path: string) => string;
  footer: React.ReactNode;
}

export function TourStepCard({ step, number, source, context, active, onGoto, onOpenInEditor, reviewUrl, footer }: TourStepCardProps) {
  const isCode = step.kind === 'code' && step.filePath && step.startLine !== null && step.endLine !== null;
  const current = isCode && source ? linesInRange(source, step.startLine!, step.endLine!) : null;
  const drifted = Boolean(current && step.anchorContent && current.join('\n') !== step.anchorContent.join('\n'));
  const changed = Boolean(isCode && source && source.status !== 'unchanged' && rangeHasChanges(source, step.startLine!, step.endLine!));

  return (
    <article
      id={`step-${number}`}
      data-step={number}
      className={`scroll-mt-[calc(var(--topbar-h)+16px)] rounded-xl border bg-surface shadow-xs transition-colors ${active ? 'border-accent/40' : 'border-line'}`}
    >
      <header className="flex items-start gap-3 px-5 pt-4 pb-3">
        <span
          className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-[11.5px] font-semibold ${active ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg-muted'}`}
        >
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] leading-snug font-semibold">{step.title}</h2>
          {isCode && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
              <span className="truncate font-mono text-fg-muted">
                {step.filePath}
                <span className="text-fg-subtle">
                  :{step.startLine}
                  {step.endLine !== step.startLine && `–${step.endLine}`}
                </span>
              </span>
              {changed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-px text-[11px] font-medium text-ok">
                  <FileDiff className="size-3" /> Changed in this diff
                </span>
              )}
              {drifted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-px text-[11px] font-medium text-warn">
                  <TriangleAlert className="size-3" /> Code changed since the tour was written
                </span>
              )}
            </div>
          )}
        </div>
        {isCode && (
          <div className="flex shrink-0 items-center gap-0.5">
            {source && source.status !== 'unchanged' && (
              <a href={reviewUrl(step.filePath!)} title="Open in review" aria-label="Open in review" className="inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-surface-2 hover:text-fg">
                <GitCompareArrows className="size-4" />
              </a>
            )}
            <IconButton label="Open in editor" onClick={() => onOpenInEditor(step.filePath!, step.startLine!)}>
              <ExternalLink className="size-4" />
            </IconButton>
          </div>
        )}
      </header>
      {isCode &&
        (source && source.status !== 'missing' ? (
          <CodeExcerpt source={source} startLine={step.startLine!} endLine={step.endLine!} context={context} />
        ) : (
          <div className="border-y border-line px-5 py-4 text-[13px] text-fg-muted">This file no longer exists in this comparison.</div>
        ))}
      {step.body.trim() && (
        <div className="px-5 py-4">
          <Markdown onGoto={onGoto}>{step.body}</Markdown>
        </div>
      )}
      {footer}
    </article>
  );
}

function rangeHasChanges(source: TourFileSource, start: number, end: number): boolean {
  let inside = false;
  for (const line of source.lines) {
    const number = source.status === 'deleted' ? line.oldNo : line.newNo;
    if (number !== null) inside = number >= start && number <= end;
    if (line.type !== 'context' && (inside || (number !== null && number >= start && number <= end))) return true;
    if (number !== null && number > end) return false;
  }
  return false;
}
