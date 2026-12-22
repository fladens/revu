import { findInstance, type Instance } from '../core/registry.ts';
import { isOutdated, launchInstance } from '../core/launch.ts';

export { isOutdated };

export async function freshInstance(root: string): Promise<Instance | null> {
  const instance = await findInstance(root);
  if (!instance || !isOutdated(instance)) return instance;
  console.error('revu: restarting the running server because revu was updated…');
  return launchInstance(root, [instance.ref, '--new', '--port', String(instance.port)]);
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
