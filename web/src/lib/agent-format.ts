const SUMMARY_KEYS = ['command', 'path', 'file', 'pattern', 'query', 'url', 'code', 'action', 'question'];

export function toolSummary(name: string, args: Record<string, unknown>): string {
  for (const key of SUMMARY_KEYS) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return oneLine(value);
  }
  const firstString = Object.values(args).find((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return firstString ? oneLine(firstString) : name;
}

function oneLine(value: string): string {
  const line = value.replace(/\s+/g, ' ').trim();
  return line.length > 90 ? `${line.slice(0, 90)}…` : line;
}
