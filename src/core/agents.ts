import { readdir, readFile } from 'node:fs/promises';
import { request, type IncomingMessage } from 'node:http';
import { join } from 'node:path';
import type { AgentRegistration, AgentSession, AgentState } from '../shared/agent.ts';
import { REVU_HOME } from './store.ts';

const AGENTS_DIR = join(REVU_HOME, 'agents');

export async function listAgents(): Promise<AgentRegistration[]> {
  const entries = await readdir(AGENTS_DIR).catch(() => [] as string[]);
  const registrations = await Promise.all(
    entries
      .filter((entry) => entry.endsWith('.json'))
      .map((entry) =>
        readFile(join(AGENTS_DIR, entry), 'utf8')
          .then((content) => JSON.parse(content) as AgentRegistration)
          .catch(() => null),
      ),
  );
  return registrations.filter((registration): registration is AgentRegistration => registration !== null && isAlive(registration.pid));
}

export async function listAgentSessions(root: string): Promise<AgentSession[]> {
  const agents = (await listAgents()).filter((agent) => agent.root === root);
  const sessions = await Promise.all(
    agents.map(async (agent) => ({ ...agent, state: await agentRequest<AgentState>(agent, 'GET', '/state').catch(() => null) })),
  );
  return sessions.filter((session) => session.state !== null).sort((a, b) => b.startedAt - a.startedAt);
}

export async function findAgent(root: string, pid: number): Promise<AgentRegistration> {
  const agent = (await listAgents()).find((candidate) => candidate.pid === pid && candidate.root === root);
  if (!agent) throw new Error(`No agent session ${pid} in this repository`);
  return agent;
}

export function agentRequest<T>(agent: AgentRegistration, method: string, path: string, body?: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: agent.socket, path, method, headers: { 'content-type': 'application/json' }, timeout: 5000 }, (response) => {
      let data = '';
      response.on('data', (chunk) => (data += chunk));
      response.on('end', () => {
        try {
          const parsed = JSON.parse(data || '{}') as T & { error?: string };
          if ((response.statusCode ?? 500) >= 400) reject(new Error(parsed.error ?? `Agent request failed (${response.statusCode})`));
          else resolve(parsed);
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Agent did not respond')));
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

export function agentEventStream(agent: AgentRegistration): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: agent.socket, path: '/events', method: 'GET' }, resolve);
    req.on('error', reject);
    req.end();
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
