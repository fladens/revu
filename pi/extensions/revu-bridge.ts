/**
 * revu bridge for pi: lets the revu browser UI show this pi session live and send prompts into it.
 *
 * Registers the session in ~/.revu/agents/pi-<pid>.json with a Unix socket that speaks a small HTTP API:
 * GET /state, GET /transcript, GET /events (SSE), POST /prompt, POST /abort.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { AGENT_PROTOCOL_VERSION, type AgentEvent, type AgentRegistration, type AgentState, type ChatItem } from '../../src/shared/agent.ts';

const AGENTS_DIR = path.join(process.env.REVU_HOME ?? path.join(os.homedir(), '.revu'), 'agents');
const MAX_TRANSCRIPT_ITEMS = 400;
const MAX_TOOL_OUTPUT = 6000;

type AnyMessage = { role: string; content?: unknown; timestamp?: number; [key: string]: unknown };
type ContentBlock = { type: string; text?: string; thinking?: string; id?: string; name?: string; arguments?: Record<string, unknown> };

export default function revuBridge(pi: ExtensionAPI) {
  let current: ExtensionContext | undefined;
  let server: http.Server | undefined;
  let socketPath: string | undefined;
  let registryPath: string | undefined;
  let registration: AgentRegistration | undefined;
  let waitingForUser = false;
  const runningTools = new Map<string, { id: string; name: string; args: Record<string, unknown> }>();
  const clients = new Set<http.ServerResponse>();

  const state = (): AgentState => ({
    idle: current?.isIdle() ?? true,
    waitingForUser,
    sessionName: pi.getSessionName() ?? null,
    model: current?.model?.id ?? null,
    queued: current?.hasPendingMessages() ? 1 : 0,
    runningTools: [...runningTools.values()],
  });

  const broadcast = (event: AgentEvent) => {
    const frame = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of clients) client.write(frame);
  };
  const broadcastState = () => broadcast({ type: 'state', state: state() });

  const writeRegistration = () => {
    if (!registration || !registryPath || !current) return;
    registration = { ...registration, sessionId: current.sessionManager.getSessionId() ?? null, sessionName: pi.getSessionName() ?? null };
    fs.writeFileSync(registryPath, JSON.stringify(registration));
  };

  const cleanup = () => {
    for (const client of clients) client.end();
    clients.clear();
    try {
      server?.close();
    } catch {}
    for (const file of [socketPath, registryPath]) {
      try {
        if (file) fs.unlinkSync(file);
      } catch {}
    }
    server = undefined;
  };

  const transcript = (ctx: ExtensionContext): ChatItem[] => {
    const items: ChatItem[] = [];
    for (const entry of ctx.sessionManager.getBranch() as { type: string; message?: AnyMessage; customType?: string; content?: unknown; display?: boolean; timestamp?: string }[]) {
      if (entry.type === 'message' && entry.message) {
        const item = toChatItem(entry.message);
        if (item) items.push(item);
      } else if (entry.type === 'custom_message' && entry.display) {
        const text = textOf(entry.content);
        if (text) items.push({ id: `note:${entry.timestamp}`, role: 'note', timestamp: Date.parse(entry.timestamp ?? '') || 0, text });
      }
    }
    return items.slice(-MAX_TRANSCRIPT_ITEMS);
  };

  const handle = (request: http.IncomingMessage, response: http.ServerResponse, body: string) => {
    const send = (status: number, data: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const ctx = current;
    if (!ctx) return send(503, { error: 'session not ready' });

    if (request.method === 'GET' && request.url === '/state') return send(200, state());
    if (request.method === 'GET' && request.url === '/transcript') return send(200, { items: transcript(ctx) });
    if (request.method === 'GET' && request.url === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      response.write(`data: ${JSON.stringify({ type: 'state', state: state() } satisfies AgentEvent)}\n\n`);
      clients.add(response);
      response.on('close', () => clients.delete(response));
      return;
    }
    if (request.method === 'POST' && request.url === '/prompt') {
      const { text } = JSON.parse(body || '{}') as { text?: unknown };
      if (typeof text !== 'string' || !text.trim()) return send(400, { error: 'text required' });
      if (ctx.isIdle()) pi.sendUserMessage(text);
      else pi.sendUserMessage(text, { deliverAs: 'followUp' });
      setTimeout(broadcastState, 50);
      return send(200, { ok: true, queued: !ctx.isIdle() });
    }
    if (request.method === 'POST' && request.url === '/abort') {
      ctx.abort();
      return send(200, { ok: true });
    }
    send(404, { error: 'not found' });
  };

  pi.on('session_start', async (_event, ctx) => {
    current = ctx;
    if (!ctx.hasUI) return;
    cleanup();
    fs.mkdirSync(AGENTS_DIR, { recursive: true, mode: 0o700 });
    removeStaleRegistrations();
    socketPath = path.join(AGENTS_DIR, `pi-${process.pid}.sock`);
    registryPath = path.join(AGENTS_DIR, `pi-${process.pid}.json`);
    try {
      fs.unlinkSync(socketPath);
    } catch {}
    registration = {
      protocol: AGENT_PROTOCOL_VERSION,
      agent: 'pi',
      pid: process.pid,
      cwd: ctx.cwd,
      root: gitRoot(ctx.cwd),
      sessionId: null,
      sessionName: null,
      socket: socketPath,
      startedAt: Date.now(),
    };
    server = http.createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        try {
          handle(request, response, body);
        } catch (error) {
          if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ error: (error as Error).message }));
        }
      });
    });
    server.listen(socketPath, () => {
      fs.chmodSync(socketPath!, 0o600);
      writeRegistration();
    });
    broadcast({ type: 'reset' });
  });

  pi.on('session_shutdown', async () => cleanup());
  process.once('exit', cleanup);

  pi.on('session_info_changed', async (_event, ctx) => {
    current = ctx;
    writeRegistration();
    broadcastState();
  });

  pi.on('message_start', async (event, ctx) => {
    current = ctx;
    const message = event.message as AnyMessage;
    if (message.role !== 'assistant') return;
    const item = toChatItem(message);
    if (item?.role === 'assistant') broadcast({ type: 'item', item: { ...item, streaming: true } });
  });

  pi.on('message_update', async (event) => {
    const update = event.assistantMessageEvent as { type: string; delta?: string };
    if (update.type !== 'text_delta' && update.type !== 'thinking_delta') return;
    broadcast({ type: 'delta', id: messageId(event.message as AnyMessage), kind: update.type === 'text_delta' ? 'text' : 'thinking', text: update.delta ?? '' });
  });

  pi.on('message_end', async (event, ctx) => {
    current = ctx;
    const item = toChatItem(event.message as AnyMessage);
    if (item) broadcast({ type: 'item', item });
  });

  pi.on('tool_execution_start', async (event) => {
    runningTools.set(event.toolCallId, { id: event.toolCallId, name: event.toolName, args: truncateArgs(event.args as Record<string, unknown>) });
    broadcastState();
  });

  pi.on('tool_execution_end', async (event) => {
    runningTools.delete(event.toolCallId);
    broadcastState();
  });

  pi.on('agent_start', async (_event, ctx) => {
    current = ctx;
    broadcastState();
  });

  pi.on('agent_settled', async (_event, ctx) => {
    current = ctx;
    runningTools.clear();
    broadcastState();
  });

  pi.on('ui_prompt_start', async () => {
    waitingForUser = true;
    broadcastState();
  });

  pi.on('ui_prompt_end', async () => {
    waitingForUser = false;
    broadcastState();
  });
}

function toChatItem(message: AnyMessage): ChatItem | null {
  const timestamp = message.timestamp ?? 0;
  switch (message.role) {
    case 'user':
      return { id: messageId(message), role: 'user', timestamp, text: textOf(message.content) };
    case 'assistant': {
      const blocks = Array.isArray(message.content) ? (message.content as ContentBlock[]) : [];
      const stopReason = message.stopReason as string | undefined;
      return {
        id: messageId(message),
        role: 'assistant',
        timestamp,
        text: blocks
          .filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join('\n\n'),
        thinking: blocks
          .filter((block) => block.type === 'thinking')
          .map((block) => block.thinking ?? '')
          .join('\n\n'),
        toolCalls: blocks
          .filter((block) => block.type === 'toolCall')
          .map((block) => ({ id: block.id ?? '', name: block.name ?? 'tool', args: truncateArgs(block.arguments ?? {}) })),
        error: stopReason === 'error' || stopReason === 'aborted' ? ((message.errorMessage as string | undefined) ?? stopReason) : null,
      };
    }
    case 'toolResult': {
      const output = textOf(message.content);
      return {
        id: messageId(message),
        role: 'tool',
        timestamp,
        toolCallId: String(message.toolCallId ?? ''),
        toolName: String(message.toolName ?? 'tool'),
        output: output.length > MAX_TOOL_OUTPUT ? `${output.slice(0, MAX_TOOL_OUTPUT)}\n…` : output,
        isError: Boolean(message.isError),
      };
    }
    case 'bashExecution':
      return { id: messageId(message), role: 'note', timestamp, text: `\`$ ${String(message.command ?? '')}\`` };
    case 'custom':
      return message.display ? { id: messageId(message), role: 'note', timestamp, text: textOf(message.content) } : null;
    default:
      return null;
  }
}

function messageId(message: AnyMessage): string {
  if (message.role === 'toolResult') return `tool:${String(message.toolCallId ?? message.timestamp)}`;
  return `${message.role}:${message.timestamp ?? 0}`;
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as ContentBlock[])
    .map((block) => (block.type === 'text' ? (block.text ?? '') : block.type === 'image' ? '[image]' : ''))
    .filter(Boolean)
    .join('\n');
}

function truncateArgs(args: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args ?? {})) {
    result[key] = typeof value === 'string' && value.length > 2000 ? `${value.slice(0, 2000)}…` : value;
  }
  return result;
}

function gitRoot(dir: string): string {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return dir;
  }
}

function removeStaleRegistrations(): void {
  for (const file of fs.readdirSync(AGENTS_DIR).filter((name) => name.endsWith('.json'))) {
    try {
      const info = JSON.parse(fs.readFileSync(path.join(AGENTS_DIR, file), 'utf8')) as AgentRegistration;
      process.kill(info.pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') continue;
      fs.rmSync(path.join(AGENTS_DIR, file), { force: true });
      fs.rmSync(path.join(AGENTS_DIR, file.replace(/\.json$/, '.sock')), { force: true });
    }
  }
}
