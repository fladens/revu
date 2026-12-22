import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { linesInRange, lastLineNumber } from '../shared/tour-lines.ts';
import type { DiffLine, Tour, TourFileSource, TourStep, TourSummary, TourView } from '../shared/types.ts';
import { loadDiff, loadFullFileDiff } from './diff.ts';
import { git, resolveRef } from './git.ts';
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
  const tour: Tour = { id: randomUUID().slice(0, 8), title: input.title, body: input.body, targetKey: input.targetKey, status: 'draft', steps: [], createdAt: now, updatedAt: now };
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

  if (input.filePath) {
    const startLine = input.startLine ?? 1;
    const endLine = input.endLine ?? startLine;
    if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) throw new Error('Invalid line range');
    const source = await loadFileSource(root, parseTarget(tour.targetKey), input.filePath);
    if (source.status === 'missing') throw new Error(`File not found in ${tour.targetKey}: ${input.filePath}`);
    const last = lastLineNumber(source);
    if (endLine > last) throw new Error(`${input.filePath} has ${last} lines; range ${startLine}-${endLine} is out of bounds`);
    Object.assign(step, { kind: 'code', filePath: input.filePath, startLine, endLine, anchorContent: linesInRange(source, startLine, endLine) });
  }

  const updated = await updateTour(root, tour.id, (current) => current.steps.push(step));
  return { tour: updated, step };
}

export async function loadTourView(root: string, idOrPrefix: string): Promise<TourView> {
  const tour = await findTour(root, idOrPrefix);
  const target = parseTarget(tour.targetKey);
  const paths = [...new Set(tour.steps.map((step) => step.filePath).filter((path): path is string => Boolean(path)))];
  const sources = await Promise.all(paths.map((path) => loadFileSource(root, target, path)));
  return { tour, target: describeTarget(target), files: Object.fromEntries(sources.map((source) => [source.path, source])) };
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
    return JSON.parse(await readFile(path, 'utf8')) as Tour;
  } catch {
    return null;
  }
}
