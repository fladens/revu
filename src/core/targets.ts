import type { TargetInfo } from '../shared/types.ts';
import { headOrEmptyTree, mergeBase, resolveRef } from './git.ts';

export type Target =
  | { kind: 'work'; key: 'work' }
  | { kind: 'staged'; key: 'staged' }
  | { kind: 'unstaged'; key: 'unstaged' }
  | { kind: 'ref'; key: string; ref: string }
  | { kind: 'range'; key: string; from: string; to: string; symmetric: boolean };

export interface ResolvedTarget {
  diffArgs: string[];
  includeUntracked: boolean;
}

export function parseTarget(input?: string | null): Target {
  const value = input?.trim() ?? '';
  if (!value || value === 'work') return { kind: 'work', key: 'work' };
  if (value === 'staged') return { kind: 'staged', key: 'staged' };
  if (value === 'unstaged') return { kind: 'unstaged', key: 'unstaged' };
  if (/^https?:\/\//.test(value)) throw new Error('GitHub PR URLs are not supported yet. Check out the branch and diff against its base instead.');

  const symmetric = value.indexOf('...');
  if (symmetric > 0) {
    const from = value.slice(0, symmetric);
    const to = value.slice(symmetric + 3) || 'HEAD';
    return { kind: 'range', key: `${from}...${to}`, from, to, symmetric: true };
  }
  const range = value.indexOf('..');
  if (range > 0) {
    const from = value.slice(0, range);
    const to = value.slice(range + 2) || 'HEAD';
    return { kind: 'range', key: `${from}..${to}`, from, to, symmetric: false };
  }
  return { kind: 'ref', key: value, ref: value };
}

export function targetFromOptions(positional: string[], base?: string, compare?: string): Target {
  if (base) return parseTarget(compare ? `${base}..${compare}` : base);
  if (positional.length >= 2) return parseTarget(`${positional[0]}..${positional[1]}`);
  return parseTarget(positional[0]);
}

export function describeTarget(target: Target): TargetInfo {
  switch (target.kind) {
    case 'work':
      return { key: target.key, label: 'Uncommitted changes', description: 'Working tree and index vs HEAD, including untracked files' };
    case 'staged':
      return { key: target.key, label: 'Staged changes', description: 'Index vs HEAD' };
    case 'unstaged':
      return { key: target.key, label: 'Unstaged changes', description: 'Working tree vs index, including untracked files' };
    case 'ref':
      return { key: target.key, label: `Changes since ${target.ref}`, description: `Merge base of ${target.ref} and HEAD vs working tree` };
    case 'range':
      return {
        key: target.key,
        label: `${target.from} ${target.symmetric ? '…' : '→'} ${target.to}`,
        description: target.symmetric ? `Merge base of ${target.from} and ${target.to} vs ${target.to}` : `${target.from} vs ${target.to}`,
      };
  }
}

export async function resolveTarget(root: string, target: Target): Promise<ResolvedTarget> {
  switch (target.kind) {
    case 'work':
      return { diffArgs: [await headOrEmptyTree(root)], includeUntracked: true };
    case 'staged':
      return { diffArgs: ['--cached', await headOrEmptyTree(root)], includeUntracked: false };
    case 'unstaged':
      return { diffArgs: [], includeUntracked: true };
    case 'ref': {
      await resolveRef(root, target.ref);
      return { diffArgs: [await mergeBase(root, target.ref, 'HEAD')], includeUntracked: true };
    }
    case 'range': {
      const to = await resolveRef(root, target.to);
      const from = target.symmetric ? await mergeBase(root, target.from, target.to) : await resolveRef(root, target.from);
      return { diffArgs: [from, to], includeUntracked: false };
    }
  }
}
