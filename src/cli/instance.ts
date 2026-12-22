import { spawn } from 'node:child_process';
import { BUILD_ID } from '../core/build.ts';
import { findInstance, type Instance } from '../core/registry.ts';

export function isOutdated(instance: Instance): boolean {
  return instance.buildId !== BUILD_ID;
}

export async function freshInstance(root: string): Promise<Instance | null> {
  const instance = await findInstance(root);
  if (!instance || !isOutdated(instance)) return instance;
  console.error('revu: restarting the running server because revu was updated…');
  const child = spawn(process.execPath, [process.argv[1], instance.ref, '--no-open', '--quiet', '--new', '--port', String(instance.port)], {
    cwd: root,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  for (let attempt = 0; attempt < 100; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const restarted = await findInstance(root);
    if (restarted && !isOutdated(restarted)) return restarted;
  }
  throw new Error('Timed out restarting the revu server. Run `revu --new` manually.');
}

export async function waitForExit(pid: number): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
