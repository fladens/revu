import type { DiffFile } from '../../../src/shared/types.ts';

export interface DirNode {
  kind: 'dir';
  name: string;
  path: string;
  children: TreeNode[];
}

export interface FileNode {
  kind: 'file';
  name: string;
  file: DiffFile;
}

export type TreeNode = DirNode | FileNode;

export function buildTree(files: DiffFile[]): TreeNode[] {
  const root: DirNode = { kind: 'dir', name: '', path: '', children: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let dir = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/');
      let child = dir.children.find((node): node is DirNode => node.kind === 'dir' && node.path === path);
      if (!child) {
        child = { kind: 'dir', name: parts[i], path, children: [] };
        dir.children.push(child);
      }
      dir = child;
    }
    dir.children.push({ kind: 'file', name: parts[parts.length - 1], file });
  }
  return root.children.map(compact);
}

function compact(node: TreeNode): TreeNode {
  if (node.kind === 'file') return node;
  let current = node;
  while (current.children.length === 1 && current.children[0].kind === 'dir') {
    const only = current.children[0];
    current = { kind: 'dir', name: `${current.name}/${only.name}`, path: only.path, children: only.children };
  }
  return { ...current, children: current.children.map(compact) };
}

export function orderedFiles(nodes: TreeNode[]): DiffFile[] {
  const files: DiffFile[] = [];
  const visit = (node: TreeNode) => {
    if (node.kind === 'file') files.push(node.file);
    else node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return files;
}
