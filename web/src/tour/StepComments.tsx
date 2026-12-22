import { MessageSquarePlus } from 'lucide-react';
import type { Thread } from '../../../src/shared/types.ts';
import { Composer } from '../components/Composer.tsx';
import { ThreadView } from '../components/ThreadView.tsx';

interface StepCommentsProps {
  threads: Thread[];
  composing: boolean;
  onCompose: (open: boolean) => void;
  onCreate: (body: string) => Promise<unknown>;
}

export function StepComments({ threads, composing, onCompose, onCreate }: StepCommentsProps) {
  if (!threads.length && !composing) {
    return (
      <div className="border-t border-line px-5 py-2">
        <button
          type="button"
          onClick={() => onCompose(true)}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-fg-muted hover:bg-surface-2 hover:text-fg"
        >
          <MessageSquarePlus className="size-3.5" /> Comment on this step
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-b-xl border-t border-line bg-surface-2/40 px-5 py-3">
      {threads.map((thread) => (
        <ThreadView key={thread.id} thread={thread} />
      ))}
      {composing ? (
        <Composer
          placeholder="Ask a question or leave a note on this step…"
          onCancel={() => onCompose(false)}
          onSubmit={async (body) => {
            await onCreate(body);
            onCompose(false);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => onCompose(true)}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-fg-muted hover:bg-surface-3 hover:text-fg"
        >
          <MessageSquarePlus className="size-3.5" /> Add comment
        </button>
      )}
    </div>
  );
}
