import { Command } from 'commander';
import open from 'open';
import { findRepoRoot } from '../core/git.ts';
import { findInstance, listInstances, removeInstance, setInstanceRef, writeInstance } from '../core/registry.ts';
import { loadDiff } from '../core/diff.ts';
import { targetFromOptions, type Target } from '../core/targets.ts';
import { startServer } from '../server/server.ts';
import { registerAgentCommands } from './agent.ts';
import { freshInstance, isOutdated, waitForExit } from './instance.ts';
import { BUILD_ID } from '../core/build.ts';

const DEFAULT_PORT = 5491;

interface StartOptions {
  base?: string;
  compare?: string;
  port: string;
  open: boolean;
  quiet?: boolean;
  new?: boolean;
  unified?: boolean;
}

process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

const program = new Command();

program
  .name('revu')
  .description('Local GitHub-style diff review with comments and persistent viewed state')
  .version('0.2.0')
  .argument('[refs...]', 'What to diff: nothing (uncommitted), staged, unstaged, <ref>, <a>..<b>, <a>...<b>')
  .option('--base <ref>', 'Base ref to compare from')
  .option('--compare <ref>', 'Ref to compare against base (default: working tree)')
  .option('--port <port>', 'Preferred port', String(DEFAULT_PORT))
  .option('--no-open', 'Do not open the browser')
  .option('--quiet', 'Minimal output')
  .option('--new', 'Stop an existing instance for this repo and start fresh')
  .option('--unified', 'Open in unified view')
  .action(async (refs: string[], options: StartOptions) => {
    const root = await findRepoRoot(process.cwd());
    const target = targetFromOptions(refs, options.base, options.compare);
    await loadDiff(root, target);

    const existing = await findInstance(root);
    let preferredPort = Number(options.port);
    if (existing && (options.new || isOutdated(existing))) {
      if (!options.new && !options.quiet) console.log('revu was updated, restarting the running server…');
      process.kill(existing.pid, 'SIGTERM');
      await waitForExit(existing.pid);
      if (options.port === String(DEFAULT_PORT)) preferredPort = existing.port;
    } else if (existing) {
      await setInstanceRef(root, target.key);
      const url = browserUrl(existing.port, target, options);
      if (!options.quiet) console.log(`revu is already running for this repo: ${url}`);
      if (options.open) await open(url);
      return;
    }

    const { server, port } = await startServer(root, preferredPort);
    await writeInstance({
      pid: process.pid,
      port,
      repoRoot: root,
      ref: target.key,
      url: `http://localhost:${port}`,
      startedAt: new Date().toISOString(),
      buildId: BUILD_ID,
    });

    const shutdown = async () => {
      await removeInstance(root);
      server.close();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    const url = browserUrl(port, target, options);
    console.log(options.quiet ? url : `revu running at ${url}\nPress Ctrl+C to stop.`);
    if (options.open) await open(url);
  });

program
  .command('open [ref]')
  .description('Open the browser for the running instance of this repo')
  .option('--tour <id>', 'Open a tour')
  .action(async (ref: string | undefined, options: { tour?: string }) => {
    const root = await findRepoRoot(process.cwd());
    const instance = await freshInstance(root);
    if (!instance) throw new Error('No revu instance running for this repo. Start one with `revu`.');
    if (options.tour) {
      const url = `${instance.url}/?tour=${encodeURIComponent(options.tour)}`;
      console.log(url);
      await open(url);
      return;
    }
    const target = targetFromOptions(ref ? [ref] : [instance.ref]);
    await setInstanceRef(root, target.key);
    const url = browserUrl(instance.port, target, {});
    console.log(url);
    await open(url);
  });

program
  .command('list')
  .description('List running instances')
  .option('--json', 'Output as JSON')
  .action(async (options: { json?: boolean }) => {
    const instances = await listInstances();
    if (options.json) {
      console.log(JSON.stringify(instances, null, 2));
      return;
    }
    if (!instances.length) console.log('No running instances.');
    for (const instance of instances) console.log(`${instance.url}  ${instance.repoRoot}  (${instance.ref}, pid ${instance.pid})`);
  });

program
  .command('kill')
  .description('Stop all running instances')
  .action(async () => {
    const instances = await listInstances();
    for (const instance of instances) process.kill(instance.pid, 'SIGTERM');
    console.log(`Stopped ${instances.length} instance(s).`);
  });

registerAgentCommands(program);

function browserUrl(port: number, target: Target, options: { unified?: boolean }): string {
  const params = new URLSearchParams();
  if (target.key !== 'work') params.set('target', target.key);
  if (options.unified) params.set('view', 'unified');
  const query = params.toString();
  return `http://localhost:${port}/${query ? `?${query}` : ''}`;
}

program.parseAsync().catch((error: unknown) => {
  console.error(`revu: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
