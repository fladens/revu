export const AGENT_PROTOCOL_VERSION = 1;

export interface AgentRegistration {
  protocol: number;
  agent: string;
  pid: number;
  cwd: string;
  root: string;
  sessionId: string | null;
  sessionName: string | null;
  socket: string;
  startedAt: number;
}

export interface AgentToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export type ChatItem =
  | { id: string; role: 'user'; timestamp: number; text: string }
  | { id: string; role: 'assistant'; timestamp: number; text: string; thinking: string; toolCalls: AgentToolCall[]; error: string | null; streaming?: boolean }
  | { id: string; role: 'tool'; timestamp: number; toolCallId: string; toolName: string; output: string; isError: boolean }
  | { id: string; role: 'note'; timestamp: number; text: string };

export interface AgentState {
  idle: boolean;
  waitingForUser: boolean;
  sessionName: string | null;
  model: string | null;
  queued: number;
  runningTools: { id: string; name: string; args: Record<string, unknown> }[];
}

export type AgentEvent =
  | { type: 'item'; item: ChatItem }
  | { type: 'delta'; id: string; kind: 'text' | 'thinking'; text: string }
  | { type: 'state'; state: AgentState }
  | { type: 'reset' };

export interface AgentSession extends AgentRegistration {
  state: AgentState | null;
}

export interface WorktreeInfo {
  path: string;
  branch: string | null;
  head: string;
  current: boolean;
  revuUrl: string | null;
  agents: number;
}
