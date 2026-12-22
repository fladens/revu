import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Side, ThreadKind, ThreadStatus } from '../shared/types.ts';
import { loadDiff, loadFullFileDiff, type DiffResult } from '../core/diff.ts';
import { defaultBranch, git } from '../core/git.ts';
import { setInstanceRef } from '../core/registry.ts';
import { loadSession, userAuthor } from '../core/session.ts';
import {
  addReply,
  addThread,
  anchorLines,
  deleteComment,
  deleteThread,
  editComment,
  setThreadStatus,
  setViewed,
  storeMtime,
  updateStore,
} from '../core/store.ts';
import { parseTarget } from '../core/targets.ts';
import { agentEventStream, agentRequest, findAgent, listAgentSessions } from '../core/agents.ts';
import { ensureInstance } from '../core/launch.ts';
import { listWorktrees } from '../core/worktrees.ts';
import { deleteTour, findTour, listTours, loadTourView, resolveStepId, tourMtime, updateTour } from '../core/tours.ts';

const POLL_INTERVAL_MS = 1500;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.png': 'image/png',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Watch {
  clients: Set<ServerResponse>;
  fingerprint: string | null;
  storeMtime: number;
  diff: DiffResult | null;
}

export interface RevuServer {
  server: Server;
  port: number;
}

export async function startServer(root: string, preferredPort: number): Promise<RevuServer> {
  const webDir = findWebDir();
  const watches = new Map<string, Watch>();
  const tourWatches = new Map<string, { clients: Set<ServerResponse>; mtime: number }>();

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 500;
      sendJson(response, status, { error: error instanceof Error ? error.message : String(error) });
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    assertLocalHost(request);
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return serveStatic(webDir, url.pathname, response);
    if (request.method !== 'GET') assertSameOriginWrite(request);

    const route = `${request.method} ${url.pathname}`;
    const targetKey = parseTarget(url.searchParams.get('target')).key;

    if (route === 'GET /api/health') return sendJson(response, 200, { ok: true });
    if (route === 'GET /api/state') {
      await setInstanceRef(root, targetKey);
      const watch = watches.get(targetKey);
      const diff = await loadDiff(root, parseTarget(targetKey));
      if (watch) {
        watch.diff = diff;
        watch.fingerprint = diff.fingerprint;
      }
      return sendJson(response, 200, await loadSession(root, targetKey, diff));
    }
    if (route === 'GET /api/events') return openEventStream(targetKey, url.searchParams.get('tour'), response);
    if (route === 'GET /api/tours') return sendJson(response, 200, await listTours(root));
    if (route === 'GET /api/agents') return sendJson(response, 200, await listAgentSessions(root));
    if (route === 'GET /api/worktrees') return sendJson(response, 200, await listWorktrees(root));
    const agentMatch = /^\/api\/agents\/(\d+)\/(transcript|events|prompt|abort)$/.exec(url.pathname);
    if (agentMatch && request.method === 'GET') {
      const agent = await findAgent(root, Number(agentMatch[1]));
      if (agentMatch[2] === 'transcript') return sendJson(response, 200, await agentRequest(agent, 'GET', '/transcript'));
      if (agentMatch[2] === 'events') {
        const upstream = await agentEventStream(agent);
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        response.write('retry: 2000\n\n');
        upstream.pipe(response);
        response.on('close', () => upstream.destroy());
        upstream.on('end', () => response.end());
        return;
      }
    }
    const tourMatch = /^\/api\/tours\/([^/]+)$/.exec(url.pathname);
    if (tourMatch && request.method === 'GET') return sendJson(response, 200, await loadTourView(root, tourMatch[1]));
    if (tourMatch && request.method === 'DELETE') {
      await deleteTour(root, tourMatch[1]);
      return sendJson(response, 200, { ok: true });
    }
    if (route === 'GET /api/targets') return sendJson(response, 200, await targetSuggestions(root));
    if (route === 'GET /api/file') {
      const path = requiredParam(url, 'path');
      const file = await loadFullFileDiff(root, parseTarget(targetKey), {
        path,
        oldPath: url.searchParams.get('oldPath') || null,
        isUntracked: url.searchParams.get('untracked') === '1',
      });
      return sendJson(response, 200, file);
    }

    const body = await readJson(request);

    if (agentMatch && request.method === 'POST') {
      assertSameOriginWrite(request);
      const agent = await findAgent(root, Number(agentMatch[1]));
      if (agentMatch[2] === 'prompt') return sendJson(response, 200, await agentRequest(agent, 'POST', '/prompt', { text: requiredString(body, 'text') }));
      if (agentMatch[2] === 'abort') return sendJson(response, 200, await agentRequest(agent, 'POST', '/abort'));
    }
    if (route === 'POST /api/worktrees/open') {
      const path = requiredString(body, 'path');
      const worktree = (await listWorktrees(root)).find((candidate) => candidate.path === path);
      if (!worktree) throw new HttpError(400, `Not a worktree of this repository: ${path}`);
      const instance = worktree.current ? null : await ensureInstance(worktree.path);
      return sendJson(response, 200, { url: instance?.url ?? null });
    }
    if (route === 'POST /api/viewed') {
      const path = requiredString(body, 'path');
      const hash = body.viewed ? requiredString(body, 'hash') : null;
      await updateStore(root, targetKey, (data) => setViewed(data, path, hash));
      return sendJson(response, 200, { ok: true });
    }
    if (route === 'POST /api/threads') {
      const kind = requiredString(body, 'kind') as ThreadKind;
      const author = await userAuthor(root);
      let anchorContent: string[] | null = null;
      if (kind === 'line') {
        const diff = watches.get(targetKey)?.diff ?? (await loadDiff(root, parseTarget(targetKey)));
        const file = diff.files.find((candidate) => candidate.path === body.filePath);
        anchorContent = anchorLines(file, body.side as Side, Number(body.startLine), Number(body.endLine ?? body.startLine));
      }
      const thread = await updateStore(root, targetKey, (data) =>
        addThread(data, {
          kind,
          filePath: (body.filePath as string | undefined) ?? null,
          side: (body.side as Side | undefined) ?? null,
          startLine: body.startLine === undefined ? null : Number(body.startLine),
          endLine: body.endLine === undefined ? null : Number(body.endLine),
          anchorContent,
          body: requiredString(body, 'body'),
          author,
        }),
      );
      return sendJson(response, 200, thread);
    }

    const tourThreadMatch = /^\/api\/tours\/([^/]+)\/threads(?:\/([^/]+)(?:\/(comments|status)(?:\/([^/]+))?)?)?$/.exec(url.pathname);
    if (tourThreadMatch) {
      const [, tourId, threadId, sub, commentId] = tourThreadMatch;
      const author = await userAuthor(root);
      if (request.method === 'POST' && !threadId) {
        const tour = await findTour(root, tourId);
        const stepId = resolveStepId(tour, requiredString(body, 'stepId'));
        let created: unknown;
        await updateTour(root, tour.id, (current) => {
          created = addThread(current, { kind: 'general', filePath: null, body: requiredString(body, 'body'), author, stepId });
        });
        return sendJson(response, 200, created);
      }
      if (threadId) {
        let result: unknown = { ok: true };
        await updateTour(root, tourId, (tour) => {
          if (request.method === 'DELETE' && !sub) deleteThread(tour, threadId);
          else if (request.method === 'POST' && sub === 'comments' && !commentId) {
            result = addReply(tour, threadId, author, requiredString(body, 'body'));
            if (body.reopen) setThreadStatus(tour, threadId, 'open');
          } else if (request.method === 'PATCH' && sub === 'comments' && commentId) result = editComment(tour, threadId, commentId, requiredString(body, 'body'));
          else if (request.method === 'DELETE' && sub === 'comments' && commentId) deleteComment(tour, threadId, commentId);
          else if (request.method === 'POST' && sub === 'status') {
            const status = requiredString(body, 'status') as ThreadStatus;
            if (!['open', 'resolved', 'dismissed'].includes(status)) throw new HttpError(400, `Invalid status: ${status}`);
            result = setThreadStatus(tour, threadId, status);
          } else throw new HttpError(404, `Unknown route: ${route}`);
        });
        return sendJson(response, 200, result);
      }
    }

    const threadMatch = /^\/api\/threads\/([^/]+)(?:\/(comments|status)(?:\/([^/]+))?)?$/.exec(url.pathname);
    if (threadMatch) {
      const [, threadId, sub, commentId] = threadMatch;
      if (request.method === 'DELETE' && !sub) {
        await updateStore(root, targetKey, (data) => deleteThread(data, threadId));
        return sendJson(response, 200, { ok: true });
      }
      if (request.method === 'POST' && sub === 'comments' && !commentId) {
        const author = await userAuthor(root);
        const thread = await updateStore(root, targetKey, (data) => {
          const updated = addReply(data, threadId, author, requiredString(body, 'body'));
          if (body.reopen && updated.status !== 'open') setThreadStatus(data, threadId, 'open');
          return updated;
        });
        return sendJson(response, 200, thread);
      }
      if (request.method === 'PATCH' && sub === 'comments' && commentId) {
        const thread = await updateStore(root, targetKey, (data) => editComment(data, threadId, commentId, requiredString(body, 'body')));
        return sendJson(response, 200, thread);
      }
      if (request.method === 'DELETE' && sub === 'comments' && commentId) {
        await updateStore(root, targetKey, (data) => deleteComment(data, threadId, commentId));
        return sendJson(response, 200, { ok: true });
      }
      if (request.method === 'POST' && sub === 'status') {
        const status = requiredString(body, 'status') as ThreadStatus;
        if (!['open', 'resolved', 'dismissed'].includes(status)) throw new HttpError(400, `Invalid status: ${status}`);
        const thread = await updateStore(root, targetKey, (data) =>
          setThreadStatus(data, threadId, status, typeof body.resolution === 'string' ? body.resolution : null),
        );
        return sendJson(response, 200, thread);
      }
    }

    if (route === 'POST /api/open-in-editor') {
      const path = requiredString(body, 'path');
      const absolute = resolve(root, path);
      if (!absolute.startsWith(root + sep)) throw new HttpError(400, 'Path outside repository');
      openInEditor(absolute, typeof body.line === 'number' ? body.line : undefined);
      return sendJson(response, 200, { ok: true });
    }

    throw new HttpError(404, `Unknown route: ${route}`);
  }

  function openEventStream(targetKey: string, tourId: string | null, response: ServerResponse): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    response.write('retry: 2000\n\n');
    let watch = watches.get(targetKey);
    if (!watch) {
      watch = { clients: new Set(), fingerprint: null, storeMtime: 0, diff: null };
      watches.set(targetKey, watch);
    }
    watch.clients.add(response);
    response.on('close', () => {
      watch.clients.delete(response);
      if (watch.clients.size === 0) watches.delete(targetKey);
    });
    if (!tourId) return;
    let tourWatch = tourWatches.get(tourId);
    if (!tourWatch) {
      tourWatch = { clients: new Set(), mtime: 0 };
      tourWatches.set(tourId, tourWatch);
    }
    tourWatch.clients.add(response);
    response.on('close', () => {
      tourWatch.clients.delete(response);
      if (tourWatch.clients.size === 0) tourWatches.delete(tourId);
    });
  }

  let polling = false;
  const poller = setInterval(async () => {
    if (polling || (watches.size === 0 && tourWatches.size === 0)) return;
    polling = true;
    try {
      for (const [targetKey, watch] of watches) {
        const [diff, mtime] = await Promise.all([loadDiff(root, parseTarget(targetKey)).catch(() => null), storeMtime(root, targetKey)]);
        const events: string[] = [];
        if (diff && watch.fingerprint !== null && diff.fingerprint !== watch.fingerprint) events.push('diff');
        if (watch.storeMtime !== 0 && mtime !== watch.storeMtime) events.push('store');
        if (diff) {
          watch.diff = diff;
          watch.fingerprint = diff.fingerprint;
        }
        watch.storeMtime = mtime || -1;
        for (const event of events) for (const client of watch.clients) client.write(`event: ${event}\ndata: {}\n\n`);
      }
      for (const [tourId, tourWatch] of tourWatches) {
        const mtime = await tourMtime(root, tourId);
        if (tourWatch.mtime !== 0 && mtime !== tourWatch.mtime) for (const client of tourWatch.clients) client.write('event: tour\ndata: {}\n\n');
        tourWatch.mtime = mtime || -1;
      }
    } finally {
      polling = false;
    }
  }, POLL_INTERVAL_MS);
  server.on('close', () => clearInterval(poller));

  const port = await listen(server, preferredPort);
  return { server, port };
}

async function targetSuggestions(root: string): Promise<{ key: string; label: string }[]> {
  const base = await defaultBranch(root);
  const branches = (await git(root, ['for-each-ref', '--sort=-committerdate', '--count=15', '--format=%(refname:short)', 'refs/heads']).catch(() => ''))
    .split('\n')
    .filter(Boolean);
  const suggestions = [
    { key: 'work', label: 'Uncommitted changes' },
    { key: 'staged', label: 'Staged changes' },
    { key: 'unstaged', label: 'Unstaged changes' },
    { key: 'HEAD~1', label: 'Last commit + uncommitted' },
  ];
  if (base) suggestions.splice(1, 0, { key: base, label: `Changes since ${base}` });
  for (const branch of branches) {
    if (branch !== base) suggestions.push({ key: branch, label: `Changes since ${branch}` });
  }
  return suggestions;
}

function listen(server: Server, port: number, attempts = 50): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      if (error.code === 'EADDRINUSE' && attempts > 1) resolvePort(listen(server, port + 1, attempts - 1));
      else reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolvePort(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

function assertLocalHost(request: IncomingMessage): void {
  const host = (request.headers.host ?? '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new HttpError(403, 'Forbidden host');
}

function assertSameOriginWrite(request: IncomingMessage): void {
  if (request.headers['x-revu'] !== '1') throw new HttpError(403, 'Missing X-Revu header');
}

function requiredParam(url: URL, name: string): string {
  const value = url.searchParams.get(name);
  if (!value) throw new HttpError(400, `Missing query parameter: ${name}`);
  return value;
}

function requiredString(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `Missing field: ${name}`);
  return value;
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function sendJson(response: ServerResponse, status: number, data: unknown): void {
  if (response.headersSent) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function serveStatic(webDir: string, pathname: string, response: ServerResponse): Promise<void> {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  let file = join(webDir, relative);
  if (!file.startsWith(webDir)) throw new HttpError(403, 'Forbidden');
  const isFile = await stat(file).then(
    (stats) => stats.isFile(),
    () => false,
  );
  if (!isFile) file = join(webDir, 'index.html');
  const content = await readFile(file);
  const immutable = file.includes(`${sep}assets${sep}`);
  response.writeHead(200, {
    'Content-Type': MIME_TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  response.end(content);
}

function findWebDir(): string {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const candidates = [process.env.REVU_WEB_DIR, join(here, 'web'), join(here, '../../dist/web')].filter((dir): dir is string => Boolean(dir));
  const found = candidates.find((dir) => existsSync(join(dir, 'index.html')));
  if (!found) throw new Error('Web UI build not found. Run `pnpm build` first.');
  return found;
}

function openInEditor(path: string, line?: number): void {
  const editor = process.env.REVU_EDITOR ?? 'code';
  const location = line ? `${path}:${line}` : path;
  const child = spawn(editor, ['-g', location], { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
}
