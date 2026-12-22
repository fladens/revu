import type { Author, SessionState } from '../shared/types.ts';
import { loadDiff, type DiffResult } from './diff.ts';
import { getRepoInfo, gitUserName } from './git.ts';
import { readStore, viewedStates } from './store.ts';
import { describeTarget, parseTarget } from './targets.ts';

export async function loadSession(root: string, targetKey: string, diff?: DiffResult): Promise<SessionState> {
  const target = parseTarget(targetKey);
  const [repo, result, store, userName] = await Promise.all([
    getRepoInfo(root),
    diff ? Promise.resolve(diff) : loadDiff(root, target),
    readStore(root, target.key),
    gitUserName(root),
  ]);
  return {
    repo,
    target: describeTarget(target),
    files: result.files,
    threads: store.threads,
    viewed: viewedStates(store, result.files),
    user: { name: userName, type: 'user' },
  };
}

export async function userAuthor(root: string): Promise<Author> {
  return { name: await gitUserName(root), type: 'user' };
}
