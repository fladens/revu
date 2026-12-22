import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import type { RepoInfo } from '../shared/types.ts';

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string,
  ) {
    super(message);
  }
}

export function git(cwd: string, args: string[], options: { allowExitCodes?: number[] } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'core.quotePath=false', ...args],
      { cwd, maxBuffer: 1024 * 1024 * 512, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const code = error && typeof error.code === 'number' ? error.code : error ? -1 : 0;
        if (error && !options.allowExitCodes?.includes(code)) {
          reject(new GitError(stderr.trim() || error.message, stderr));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export async function findRepoRoot(cwd: string): Promise<string> {
  try {
    return (await git(cwd, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    throw new Error('Not inside a git repository.');
  }
}

export async function getRepoInfo(root: string): Promise<RepoInfo> {
  const branch = (await git(root, ['branch', '--show-current']).catch(() => '')).trim();
  return { root, name: basename(root), branch: branch || null };
}

export async function resolveRef(root: string, ref: string): Promise<string> {
  try {
    return (await git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])).trim();
  } catch {
    throw new Error(`Unknown git ref: ${ref}`);
  }
}

export async function headOrEmptyTree(root: string): Promise<string> {
  try {
    return (await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD'])).trim();
  } catch {
    return EMPTY_TREE;
  }
}

export async function mergeBase(root: string, a: string, b: string): Promise<string> {
  try {
    return (await git(root, ['merge-base', a, b])).trim();
  } catch {
    return resolveRef(root, a);
  }
}

export async function listUntracked(root: string): Promise<string[]> {
  const output = await git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  return output.split('\0').filter(Boolean);
}

export async function defaultBranch(root: string): Promise<string | null> {
  const remoteHead = (await git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']).catch(() => '')).trim();
  if (remoteHead) return remoteHead.replace(/^origin\//, '');
  for (const candidate of ['main', 'master']) {
    const exists = await resolveRef(root, candidate).then(
      () => true,
      () => false,
    );
    if (exists) return candidate;
  }
  return null;
}

export async function gitUserName(root: string): Promise<string> {
  return (await git(root, ['config', 'user.name']).catch(() => '')).trim() || 'You';
}

export const DIFF_FLAGS = [
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-relative',
  '--find-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];
