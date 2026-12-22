import { X } from 'lucide-react';
import { IconButton, Kbd } from './ui.tsx';

const GROUPS: { title: string; items: [keys: string[], description: string][] }[] = [
  {
    title: 'Navigation',
    items: [
      [['j'], 'Next file'],
      [['k'], 'Previous file'],
      [['n'], 'Next open comment'],
      [['p'], 'Previous open comment'],
      [['/'], 'Filter files'],
    ],
  },
  {
    title: 'Review',
    items: [
      [['r'], 'Toggle current file as viewed'],
      [['x'], 'Collapse / expand current file'],
      [['Shift', 'X'], 'Collapse / expand all files'],
      [['⌘', '↵'], 'Submit comment'],
      [['Shift', 'click'], 'Extend line selection'],
    ],
  },
  {
    title: 'View',
    items: [
      [['s'], 'Split view'],
      [['u'], 'Unified view'],
      [['t'], 'Cycle theme'],
      [['b'], 'Toggle sidebar'],
      [['a'], 'Toggle agent panel'],
      [['?'], 'Show shortcuts'],
    ],
  },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Keyboard shortcuts</h2>
          <IconButton label="Close" onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </div>
        <div className="space-y-4">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-1.5 text-[11.5px] font-semibold tracking-wide text-fg-subtle uppercase">{group.title}</h3>
              <div className="space-y-1">
                {group.items.map(([keys, description]) => (
                  <div key={description} className="flex items-center justify-between text-[13px]">
                    <span className="text-fg-muted">{description}</span>
                    <span className="flex gap-1">
                      {keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
