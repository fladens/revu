import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { linesInRange, lastLineNumber } from '../shared/tour-lines.ts';
import type { DiffLine, Tour, TourFileSource, TourStep, TourSummary, TourView } from '../shared/types.ts';
import { loadDiff, loadFullFileDiff } from './diff.ts';
import { getRepoInfo, git, resolveRef } from './git.ts';
import { repoDir, writeJsonAtomic } from './store.ts';
import { describeTarget, parseTarget, type Target } from './targets.ts';

function toursDir(root: string): string {
  return join(repoDir(root), 'tours');
}

function tourPath(root: string, id: string): string {
  return join(toursDir(root), `${id}.json`);
}

export async function listTours(root: string): Promise<TourSummary[]> {
  const entries = await readdir(toursDir(root)).catch(() => [] as string[]);
  const tours = await Promise.all(entries.filter((entry) => entry.endsWith('.json')).map((entry) => readTourFile(join(toursDir(root), entry))));
  return tours
    .filter((tour): tour is Tour => tour !== null)
    .map((tour) => ({
      id: tour.id,
      title: tour.title,
      targetKey: tour.targetKey,
      status: tour.status,
      stepCount: tour.steps.length,
      openThreads: tour.threads.filter((thread) => thread.status === 'open').length,
      createdAt: tour.createdAt,
      updatedAt: tour.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function findTour(root: string, idOrPrefix: string): Promise<Tour> {
  const exact = await readTourFile(tourPath(root, idOrPrefix));
  if (exact) return exact;
  const matches = (await listTours(root)).filter((tour) => tour.id.startsWith(idOrPrefix));
  if (matches.length === 0) throw new Error(`Tour not found: ${idOrPrefix}`);
  if (matches.length > 1) throw new Error(`Tour id prefix is ambiguous: ${idOrPrefix}`);
  return (await readTourFile(tourPath(root, matches[0].id)))!;
}

export async function tourMtime(root: string, id: string): Promise<number> {
  return stat(tourPath(root, id)).then(
    (stats) => stats.mtimeMs,
    () => 0,
  );
}

export async function createTour(root: string, input: { title: string; body: string; targetKey: string }): Promise<Tour> {
  const now = new Date().toISOString();
  const tour: Tour = { id: randomUUID().slice(0, 8), title: input.title, body: input.body, targetKey: input.targetKey, status: 'draft', steps: [], threads: [], createdAt: now, updatedAt: now };
  await writeJsonAtomic(tourPath(root, tour.id), tour);
  return tour;
}

export async function updateTour(root: string, idOrPrefix: string, update: (tour: Tour) => void): Promise<Tour> {
  const tour = await findTour(root, idOrPrefix);
  update(tour);
  tour.updatedAt = new Date().toISOString();
  await writeJsonAtomic(tourPath(root, tour.id), tour);
  return tour;
}

export async function deleteTour(root: string, idOrPrefix: string): Promise<void> {
  const tour = await findTour(root, idOrPrefix);
  await rm(tourPath(root, tour.id), { force: true });
}

export interface NewStepInput {
  title: string;
  body: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
}

export async function addTourStep(root: string, idOrPrefix: string, input: NewStepInput): Promise<{ tour: Tour; step: TourStep }> {
  const tour = await findTour(root, idOrPrefix);
  const step: TourStep = { id: randomUUID().slice(0, 8), kind: 'note', title: input.title, body: input.body, filePath: null, startLine: null, endLine: null, anchorContent: null };
  if (input.filePath) Object.assign(step, await codeAnchor(root, tour, input.filePath, input.startLine, input.endLine));
  const updated = await updateTour(root, tour.id, (current) => current.steps.push(step));
  return { tour: updated, step };
}

export async function updateTourStep(root: string, idOrPrefix: string, stepRef: string, input: Partial<NewStepInput>): Promise<{ tour: Tour; step: TourStep }> {
  const tour = await findTour(root, idOrPrefix);
  const existing = findStep(tour, stepRef);
  if (!existing) throw new Error(`Step not found: ${stepRef}`);
  const changes: Partial<TourStep> = {};
  if (input.title !== undefined) changes.title = input.title;
  if (input.body !== undefined) changes.body = input.body;
  const filePath = input.filePath ?? existing.filePath;
  if (filePath && (input.filePath !== undefined || input.startLine !== undefined || input.endLine !== undefined)) {
    const startLine = input.startLine ?? existing.startLine ?? 1;
    Object.assign(changes, await codeAnchor(root, tour, filePath, startLine, input.endLine ?? (input.startLine !== undefined ? startLine : (existing.endLine ?? startLine))));
  }
  let step = existing;
  const updated = await updateTour(root, tour.id, (current) => {
    step = Object.assign(current.steps.find((candidate) => candidate.id === existing.id)!, changes);
  });
  return { tour: updated, step };
}

export function findStep(tour: Tour, ref: string): TourStep | null {
  if (/^\d+$/.test(ref)) return tour.steps[Number(ref) - 1] ?? null;
  return tour.steps.find((step) => step.id === ref || step.id.startsWith(ref)) ?? null;
}

export function resolveStepId(tour: Tour, ref: string): string {
  if (ref === 'intro' || ref === '0') return 'intro';
  const step = findStep(tour, ref);
  if (!step) throw new Error(`Step not found: ${ref}`);
  return step.id;
}

async function codeAnchor(root: string, tour: Tour, filePath: string, start?: number, end?: number): Promise<Partial<TourStep>> {
  const startLine = start ?? 1;
  const endLine = end ?? startLine;
  if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) throw new Error('Invalid line range');
  const source = await loadFileSource(root, parseTarget(tour.targetKey), filePath);
  if (source.status === 'missing') throw new Error(`File not found in ${tour.targetKey}: ${filePath}`);
  const last = lastLineNumber(source);
  if (endLine > last) throw new Error(`${filePath} has ${last} lines; range ${startLine}-${endLine} is out of bounds`);
  return { kind: 'code', filePath, startLine, endLine, anchorContent: linesInRange(source, startLine, endLine) };
}

export async function loadTourView(root: string, idOrPrefix: string): Promise<TourView> {
  const tour = await findTour(root, idOrPrefix);
  const target = parseTarget(tour.targetKey);
  const paths = [...new Set(tour.steps.map((step) => step.filePath).filter((path): path is string => Boolean(path)))];
  const [sources, repo] = await Promise.all([Promise.all(paths.map((path) => loadFileSource(root, target, path))), getRepoInfo(root)]);
  return { tour, repo, target: describeTarget(target), files: Object.fromEntries(sources.map((source) => [source.path, source])) };
}

export async function loadFileSource(root: string, target: Target, path: string): Promise<TourFileSource> {
  assertInsideRepo(root, path);
  const { files } = await loadDiff(root, target);
  const changed = files.find((file) => file.path === path);
  if (changed) {
    const full = changed.isBinary ? null : await loadFullFileDiff(root, target, changed);
    const lines = full ? full.hunks.flatMap((hunk) => hunk.lines) : [];
    return { path, status: changed.status, lines, hash: hashLines(lines) };
  }

  const content = await readTargetFile(root, target, path);
  if (content === null) return { path, status: 'missing', lines: [], hash: '' };
  const lines: DiffLine[] = (content.endsWith('\n') ? content.slice(0, -1) : content)
    .split('\n')
    .map((line, index) => ({ type: 'context', content: line.replace(/\r$/, ''), oldNo: index + 1, newNo: index + 1 }));
  return { path, status: 'unchanged', lines, hash: hashLines(lines) };
}

async function readTargetFile(root: string, target: Target, path: string): Promise<string | null> {
  if (target.kind === 'staged') return git(root, ['show', `:${path}`]).catch(() => null);
  if (target.kind === 'range') {
    const to = await resolveRef(root, target.to);
    return git(root, ['show', `${to}:${path}`]).catch(() => null);
  }
  return readFile(join(root, path), 'utf8').catch(() => null);
}

function assertInsideRepo(root: string, path: string): void {
  const absolute = resolve(root, path);
  if (!absolute.startsWith(root + sep)) throw new Error(`Path outside repository: ${path}`);
}

function hashLines(lines: DiffLine[]): string {
  const hash = createHash('sha1');
  for (const line of lines) hash.update(`${line.type}${line.content}\n`);
  return hash.digest('hex');
}

async function readTourFile(path: string): Promise<Tour | null> {
  try {
    const tour = JSON.parse(await readFile(path, 'utf8')) as Tour;
    tour.threads ??= [];
    return tour;
  } catch {
    return null;
  }
}
