import { spawn } from 'node:child_process';
import { BUILD_ID } from './build.ts';
import { findInstance, type Instance } from './registry.ts';

export function isOutdated(instance: Instance): boolean {
  return instance.buildId !== BUILD_ID;
}

export async function launchInstance(root: string, args: string[]): Promise<Instance> {
  const child = spawn(process.execPath, [process.argv[1], ...args, '--no-open', '--quiet'], { cwd: root, detached: true, stdio: 'ignore' });
  child.unref();
  for (let attempt = 0; attempt < 100; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    const instance = await findInstance(root);
    if (instance && !isOutdated(instance)) return instance;
  }
  throw new Error(`Timed out starting revu in ${root}`);
}

export async function ensureInstance(root: string): Promise<Instance> {
  const instance = await findInstance(root);
  if (instance && !isOutdated(instance)) return instance;
  return launchInstance(root, instance ? [instance.ref, '--new', '--port', String(instance.port)] : []);
}
