import type { WorktreeInfo } from '../shared/agent.ts';
import { listAgents } from './agents.ts';
import { git } from './git.ts';
import { listInstances } from './registry.ts';

export async function listWorktrees(root: string): Promise<WorktreeInfo[]> {
  const output = await git(root, ['worktree', 'list', '--porcelain']);
  const [instances, agents] = await Promise.all([listInstances(), listAgents()]);
  const worktrees: WorktreeInfo[] = [];
  for (const block of output.split('\n\n')) {
    const lines = block.split('\n');
    const path = lines.find((line) => line.startsWith('worktree '))?.slice('worktree '.length);
    if (!path || lines.includes('bare') || lines.includes('prunable')) continue;
    const branch = lines.find((line) => line.startsWith('branch '))?.slice('branch refs/heads/'.length) ?? null;
    worktrees.push({
      path,
      branch,
      head: lines.find((line) => line.startsWith('HEAD '))?.slice(5, 12) ?? '',
      current: path === root,
      revuUrl: instances.find((instance) => instance.repoRoot === path)?.url ?? null,
      agents: agents.filter((agent) => agent.root === path).length,
    });
  }
  return worktrees;
}
