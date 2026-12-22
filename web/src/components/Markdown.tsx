import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MermaidDiagram } from './MermaidDiagram.tsx';

export interface GotoTarget {
  path: string;
  startLine: number | null;
  endLine: number | null;
}

interface MarkdownProps {
  children: string;
  onGoto?: (target: GotoTarget) => void;
}

const GOTO = /^goto:(.+?)(?::(\d+)(?:-(\d+))?)?$/;

export function parseGoto(href: string): GotoTarget | null {
  const match = GOTO.exec(href);
  if (!match) return null;
  const startLine = match[2] ? Number(match[2]) : null;
  return { path: decodeURIComponent(match[1]), startLine, endLine: match[3] ? Number(match[3]) : startLine };
}

export function Markdown({ children, onGoto }: MarkdownProps) {
  return (
    <div className="markdown text-[13.5px] text-fg">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith('goto:') ? url : defaultUrlTransform(url))}
        components={{
          a: ({ node: _node, href, children: label, ...props }) => {
            const goto = href ? parseGoto(href) : null;
            if (goto) {
              return (
                <button
                  type="button"
                  disabled={!onGoto}
                  title={`${goto.path}${goto.startLine ? `:${goto.startLine}` : ''}`}
                  onClick={() => onGoto?.(goto)}
                  className="goto-link"
                >
                  {label}
                </button>
              );
            }
            return <a {...props} href={href} target="_blank" rel="noreferrer">{label}</a>;
          },
          pre: ({ node, children: content, ...props }) => {
            const code = node?.children[0];
            if (code?.type === 'element' && code.tagName === 'code') {
              const classes = (code.properties.className as string[] | undefined) ?? [];
              if (classes.includes('language-mermaid')) {
                const text = code.children.map((child) => (child.type === 'text' ? child.value : '')).join('');
                return <MermaidDiagram code={text.trim()} />;
              }
            }
            return <pre {...props}>{content}</pre>;
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
