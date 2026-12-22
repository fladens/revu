import { fileDomId } from './format.ts';

const FILE_HEADER_HEIGHT = 44;
const GAP = 8;
const LINE_CONTEXT = 3 * 20;

export function topOffset(): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-h')) || 52;
}

export function fileElement(path: string): HTMLElement | null {
  return document.getElementById(fileDomId(path));
}

export function threadElement(threadId: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(threadId)}"]`);
}

export function isFileHeaderAtTop(path: string | null): boolean {
  const element = path ? fileElement(path) : null;
  return Boolean(element && Math.abs(element.getBoundingClientRect().top - topOffset()) < 12);
}

export function scrollToFile(path: string, flash = true): void {
  const element = fileElement(path);
  if (!element) return;
  window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - topOffset() - GAP + 1, behavior: 'instant' });
  if (flash) flashElement(element);
}

export function scrollToThread(threadId: string): boolean {
  const element = threadElement(threadId);
  if (!element) return false;
  const lineContext = element.closest('table') ? LINE_CONTEXT : 0;
  const offset = topOffset() + (element.closest('section[data-path]') ? FILE_HEADER_HEIGHT : 0) + GAP * 2 + lineContext;
  window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - offset, behavior: 'instant' });
  flashElement(element);
  return true;
}

export function revealIfNeeded(element: HTMLElement): void {
  const rect = element.getBoundingClientRect();
  const top = topOffset() + (element.closest('section[data-path]') ? FILE_HEADER_HEIGHT : 0) + GAP;
  const bottom = window.innerHeight - GAP * 2;
  if (rect.top < top) window.scrollBy({ top: rect.top - top, behavior: 'smooth' });
  else if (rect.bottom > bottom) window.scrollBy({ top: Math.min(rect.bottom - bottom, rect.top - top), behavior: 'smooth' });
}

export function preserveScroll(path: string, collapsing: boolean, update: () => void): void {
  const element = fileElement(path);
  const top = element?.getBoundingClientRect().top ?? 0;
  const headerStuck = Boolean(element && top < topOffset() - 1);
  update();
  if (!element) return;
  if (collapsing && headerStuck) {
    window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - topOffset() - GAP, behavior: 'instant' });
    return;
  }
  const drift = element.getBoundingClientRect().top - top;
  if (Math.abs(drift) > 1) window.scrollBy({ top: drift, behavior: 'instant' });
}

function flashElement(element: HTMLElement): void {
  element.classList.remove('flash');
  void element.offsetWidth;
  element.classList.add('flash');
}
