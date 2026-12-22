import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REVU_HOME, repoId } from './store.ts';

export interface Instance {
  pid: number;
  port: number;
  repoRoot: string;
  ref: string;
  url: string;
  startedAt: string;
  buildId?: string;
}

const INSTANCES_DIR = join(REVU_HOME, 'instances');

function instancePath(root: string): string {
  return join(INSTANCES_DIR, `${repoId(root)}.json`);
}

export async function writeInstance(instance: Instance): Promise<void> {
  await mkdir(INSTANCES_DIR, { recursive: true });
  await writeFile(instancePath(instance.repoRoot), `${JSON.stringify(instance, null, 2)}\n`);
}

export async function removeInstance(root: string, pid = process.pid): Promise<void> {
  const instance = await readInstanceFile(instancePath(root));
  if (instance?.pid === pid) await rm(instancePath(root), { force: true });
}

export async function setInstanceRef(root: string, ref: string): Promise<void> {
  const instance = await findInstance(root);
  if (instance && instance.ref !== ref) await writeInstance({ ...instance, ref });
}

export async function findInstance(root: string): Promise<Instance | null> {
  const instance = await readInstanceFile(instancePath(root));
  if (!instance) return null;
  if (!isAlive(instance.pid)) {
    await rm(instancePath(root), { force: true });
    return null;
  }
  return instance;
}

export async function listInstances(): Promise<Instance[]> {
  const entries = await readdir(INSTANCES_DIR).catch(() => [] as string[]);
  const instances = await Promise.all(entries.filter((entry) => entry.endsWith('.json')).map((entry) => readInstanceFile(join(INSTANCES_DIR, entry))));
  const alive: Instance[] = [];
  for (const instance of instances) {
    if (!instance) continue;
    if (isAlive(instance.pid)) alive.push(instance);
    else await rm(instancePath(instance.repoRoot), { force: true });
  }
  return alive;
}

async function readInstanceFile(path: string): Promise<Instance | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as Instance;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}
