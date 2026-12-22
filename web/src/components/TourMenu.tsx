import { Route, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { TourSummary } from '../../../src/shared/types.ts';
import { api } from '../lib/api.ts';
import { relativeTime } from '../lib/format.ts';

export function TourMenu() {
  const [open, setOpen] = useState(false);
  const [tours, setTours] = useState<TourSummary[] | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    void api.tours().then(setTours);
    const onClick = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, [open]);

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg"
      >
        <Route className="size-4" /> Tours
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-40 w-96 rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          {tours === null ? (
            <p className="px-3 py-4 text-center text-[12.5px] text-fg-subtle">Loading…</p>
          ) : tours.length === 0 ? (
            <div className="px-3 py-4 text-center text-[12.5px] text-fg-muted">
              <p className="font-medium text-fg">No tours yet</p>
              <p className="mt-1">
                Ask your agent: <code className="rounded bg-surface-3 px-1 font-mono">/revu-tour how does X work?</code>
              </p>
            </div>
          ) : (
            <div className="scrollbar-thin max-h-96 overflow-y-auto">
              {tours.map((tour) => (
                <div key={tour.id} className="group flex items-center gap-1 rounded-md hover:bg-surface-2">
                  <a href={`/?tour=${tour.id}`} className="min-w-0 flex-1 px-2.5 py-2">
                    <span className="block truncate text-[13px] font-medium text-fg">{tour.title}</span>
                    <span className="block truncate text-[11.5px] text-fg-subtle">
                      {tour.stepCount} steps · {tour.targetKey} · {relativeTime(tour.updatedAt)}
                      {tour.openThreads > 0 && ` · ${tour.openThreads} open ${tour.openThreads === 1 ? 'comment' : 'comments'}`}
                      {tour.status === 'draft' && ' · draft'}
                    </span>
                  </a>
                  <button
                    type="button"
                    title="Delete tour"
                    aria-label="Delete tour"
                    onClick={async () => {
                      if (!confirm(`Delete tour "${tour.title}"?`)) return;
                      await api.deleteTour(tour.id);
                      setTours((current) => current?.filter((candidate) => candidate.id !== tour.id) ?? null);
                    }}
                    className="mr-1 rounded-md p-1.5 text-fg-subtle opacity-0 group-hover:opacity-100 hover:bg-surface-3 hover:text-deleted"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
