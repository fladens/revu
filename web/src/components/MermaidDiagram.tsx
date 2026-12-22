import { Maximize2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useIsDark } from '../lib/theme.ts';
import { IconButton } from './ui.tsx';

type Mermaid = typeof import('mermaid').default;

let mermaidPromise: Promise<Mermaid> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();
let counter = 0;

function renderMermaid(code: string, dark: boolean): Promise<string> {
  mermaidPromise ??= import('mermaid').then((module) => module.default);
  const job = renderQueue.then(async () => {
    const mermaid = await mermaidPromise!;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: dark ? 'dark' : 'neutral',
      fontFamily: "'Geist Variable', ui-sans-serif, system-ui, sans-serif",
    });
    const { svg } = await mermaid.render(`revu-mermaid-${counter++}`, code);
    return svg;
  });
  renderQueue = job.catch(() => undefined);
  return job;
}

export function MermaidDiagram({ code }: { code: string }) {
  const dark = useIsDark();
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    renderMermaid(code, dark)
      .then((result) => {
        if (cancelled) return;
        setSvg(result);
        setError(null);
      })
      .catch((cause: unknown) => !cancelled && setError(cause instanceof Error ? cause.message : String(cause)));
    return () => {
      cancelled = true;
    };
  }, [code, dark]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setFullscreen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  if (error) {
    return (
      <div className="rounded-lg border border-deleted/30 bg-deleted/5 p-3 text-[12px]">
        <p className="mb-2 font-medium text-deleted">Diagram failed to render: {error.split('\n')[0]}</p>
        <pre className="!m-0 !border-0 !bg-transparent !p-0 font-mono text-fg-muted">{code}</pre>
      </div>
    );
  }

  return (
    <>
      <div className="group relative flex min-h-24 justify-center overflow-x-auto rounded-lg border border-line bg-surface-2/50 p-4">
        {svg ? <div ref={container} className="mermaid-diagram" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="m-auto text-[12px] text-fg-subtle">Rendering diagram…</div>}
        {svg && (
          <IconButton label="Fullscreen" className="absolute top-2 right-2 bg-surface opacity-0 shadow-sm group-hover:opacity-100" onClick={() => setFullscreen(true)}>
            <Maximize2 className="size-3.5" />
          </IconButton>
        )}
      </div>
      {fullscreen && svg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-8 backdrop-blur-sm" onMouseDown={() => setFullscreen(false)}>
          <div className="relative max-h-full max-w-full overflow-auto rounded-2xl border border-line bg-surface p-8 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
            <IconButton label="Close" className="absolute top-3 right-3" onClick={() => setFullscreen(false)}>
              <X className="size-4" />
            </IconButton>
            <div className="mermaid-diagram mermaid-diagram-large" dangerouslySetInnerHTML={{ __html: svg }} />
          </div>
        </div>
      )}
    </>
  );
}
