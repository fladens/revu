import { readFile } from 'node:fs/promises';
import type { Command } from 'commander';
import type { Author, Side, Thread, ThreadStatus } from '../shared/types.ts';
import { loadDiff, loadRawPatch } from '../core/diff.ts';
import { findRepoRoot } from '../core/git.ts';
import { findInstance } from '../core/registry.ts';
import { addReply, addThread, anchorLines, readStore, setThreadStatus, updateStore } from '../core/store.ts';
import { parseTarget, type Target } from '../core/targets.ts';
import { freshInstance } from './instance.ts';
import { addTourStep, createTour, deleteTour, listTours, updateTour } from '../core/tours.ts';

const GENERAL_FILE_PATH = '__general__';

interface AgentContext {
  root: string;
  target: Target;
}

export function registerAgentCommands(program: Command): void {
  const agent = program
    .command('agent')
    .description('Commands for coding agents to read and write review comments')
    .option('--target <ref>', 'Diff target (defaults to the one open in the browser, else uncommitted changes)')
    .option('--author <name>', 'Author name for agent comments', 'Agent');

  agent
    .command('diff')
    .description('Print the unified diff for the current target (includes untracked files)')
    .action(async () => {
      const { root, target } = await context(agent);
      process.stdout.write(await loadRawPatch(root, target));
    });

  agent
    .command('list')
    .description('List comment threads (use --json for full details)')
    .option('--status <status>', 'Filter by status (open, resolved, dismissed)')
    .option('--json', 'Output as JSON')
    .action(async (options: { status?: ThreadStatus; json?: boolean }) => {
      const { root, target } = await context(agent);
      const store = await readStore(root, target.key);
      const threads = store.threads.filter((thread) => !options.status || thread.status === options.status);
      if (options.json) {
        console.log(JSON.stringify(threads.map(toJson), null, 2));
        return;
      }
      console.log(`Target: ${target.key} — ${threads.length} thread(s)`);
      for (const thread of threads) console.log(formatThread(thread));
    });

  agent
    .command('comment')
    .description('Create a comment on a line or line range')
    .requiredOption('--file <path>', 'File path relative to repo root')
    .requiredOption('--line <n>', 'Line number (1-indexed)')
    .option('--end-line <n>', 'End line for multi-line comments')
    .option('--side <side>', 'Diff side: new or old', 'new')
    .requiredOption('--body <text>', 'Comment body (markdown)')
    .action(async (options: { file: string; line: string; endLine?: string; side: Side; body: string }) => {
      const { root, target } = await context(agent);
      const startLine = Number(options.line);
      const endLine = Number(options.endLine ?? options.line);
      if (!Number.isInteger(startLine) || !Number.isInteger(endLine) || startLine < 1 || endLine < startLine) {
        throw new Error('Invalid --line / --end-line');
      }
      if (options.side !== 'new' && options.side !== 'old') throw new Error('--side must be new or old');
      const { files } = await loadDiff(root, target);
      const file = files.find((candidate) => candidate.path === options.file);
      if (!file) throw new Error(`File not in current diff (${target.key}): ${options.file}`);
      const anchorContent = anchorLines(file, options.side, startLine, endLine);
      if (!anchorContent) console.error(`Warning: ${options.file}:${startLine}-${endLine} (${options.side}) is not fully visible in the diff.`);
      const thread = await updateStore(root, target.key, (data) =>
        addThread(data, { kind: 'line', filePath: file.path, side: options.side, startLine, endLine, anchorContent, body: options.body, author: author(agent) }),
      );
      console.log(`Created thread ${thread.id.slice(0, 8)} on ${file.path}:${startLine}${endLine !== startLine ? `-${endLine}` : ''}`);
    });

  agent
    .command('file-comment')
    .description('Create a comment on a whole file')
    .requiredOption('--file <path>', 'File path relative to repo root')
    .requiredOption('--body <text>', 'Comment body (markdown)')
    .action(async (options: { file: string; body: string }) => {
      const { root, target } = await context(agent);
      const { files } = await loadDiff(root, target);
      if (!files.some((candidate) => candidate.path === options.file)) throw new Error(`File not in current diff (${target.key}): ${options.file}`);
      const thread = await updateStore(root, target.key, (data) => addThread(data, { kind: 'file', filePath: options.file, body: options.body, author: author(agent) }));
      console.log(`Created file thread ${thread.id.slice(0, 8)} on ${options.file}`);
    });

  agent
    .command('general-comment')
    .description('Create a comment on the whole diff')
    .requiredOption('--body <text>', 'Comment body (markdown)')
    .action(async (options: { body: string }) => {
      const { root, target } = await context(agent);
      const thread = await updateStore(root, target.key, (data) => addThread(data, { kind: 'general', filePath: null, body: options.body, author: author(agent) }));
      console.log(`Created general thread ${thread.id.slice(0, 8)}`);
    });

  agent
    .command('reply <thread-id>')
    .description('Reply to a thread')
    .requiredOption('--body <text>', 'Reply body (markdown)')
    .action(async (threadId: string, options: { body: string }) => {
      const { root, target } = await context(agent);
      const thread = await updateStore(root, target.key, (data) => addReply(data, threadId, author(agent), options.body));
      console.log(`Replied to ${thread.id.slice(0, 8)}`);
    });

  agent
    .command('resolve <thread-id>')
    .description('Resolve a thread (marks as fixed)')
    .option('--summary <text>', 'What was done to resolve it')
    .action(async (threadId: string, options: { summary?: string }) => {
      await closeThread(agent, threadId, 'resolved', options.summary);
    });

  agent
    .command('dismiss <thread-id>')
    .description("Dismiss a thread (marks as won't fix)")
    .option('--reason <text>', 'Why the thread is dismissed')
    .action(async (threadId: string, options: { reason?: string }) => {
      await closeThread(agent, threadId, 'dismissed', options.reason);
    });

  registerTourCommands(agent);
}

function registerTourCommands(agent: Command): void {
  const tour = agent.command('tour').description('Create guided tours with code excerpts, explanations and diagrams');
  const bodyOptions = (command: Command) =>
    command.option('--body <markdown>', 'Markdown body ("-" reads stdin)').option('--body-file <path>', 'Read the markdown body from a file');

  bodyOptions(
    tour
      .command('create')
      .description('Start a new tour; the intro body is shown before the first step')
      .requiredOption('--title <text>', 'Short tour title (3-6 words)')
      .option('--json', 'Output as JSON'),
  ).action(async (options: BodyOptions & { title: string; json?: boolean }) => {
    const { root, target } = await context(agent);
    const created = await createTour(root, { title: options.title, body: await readBody(options), targetKey: target.key });
    print(options.json, created, `Created tour ${created.id} (${target.key})`);
  });

  bodyOptions(
    tour
      .command('step <tour-id>')
      .description('Add a code step: an excerpt of a file with the explanation shown below it')
      .requiredOption('--file <path>', 'File path relative to repo root')
      .requiredOption('--line <n>', 'First line of the highlighted range')
      .option('--end-line <n>', 'Last line of the highlighted range')
      .requiredOption('--title <text>', 'Step title')
      .option('--json', 'Output as JSON'),
  ).action(async (tourId: string, options: BodyOptions & { file: string; line: string; endLine?: string; title: string; json?: boolean }) => {
    const { root } = await context(agent);
    const { step, tour: updated } = await addTourStep(root, tourId, {
      title: options.title,
      body: await readBody(options),
      filePath: options.file,
      startLine: Number(options.line),
      endLine: Number(options.endLine ?? options.line),
    });
    print(options.json, step, `Added step ${updated.steps.length} to ${updated.id}: ${options.file}:${step.startLine}-${step.endLine}`);
  });

  bodyOptions(
    tour
      .command('note <tour-id>')
      .description('Add a step without code, e.g. an overview or a diagram')
      .requiredOption('--title <text>', 'Step title')
      .option('--json', 'Output as JSON'),
  ).action(async (tourId: string, options: BodyOptions & { title: string; json?: boolean }) => {
    const { root } = await context(agent);
    const { step, tour: updated } = await addTourStep(root, tourId, { title: options.title, body: await readBody(options) });
    print(options.json, step, `Added note step ${updated.steps.length} to ${updated.id}`);
  });

  tour
    .command('done <tour-id>')
    .description('Mark the tour as ready and print its URL')
    .option('--json', 'Output as JSON')
    .action(async (tourId: string, options: { json?: boolean }) => {
      const { root } = await context(agent);
      const updated = await updateTour(root, tourId, (current) => {
        current.status = 'ready';
      });
      const instance = await freshInstance(root);
      const url = instance ? `${instance.url}/?tour=${updated.id}` : null;
      print(options.json, { id: updated.id, url }, url ? `Tour ready: ${url}` : `Tour ${updated.id} ready. Start revu and run \`revu open --tour ${updated.id}\`.`);
    });

  tour
    .command('list')
    .description('List tours of this repository')
    .option('--json', 'Output as JSON')
    .action(async (options: { json?: boolean }) => {
      const { root } = await context(agent);
      const tours = await listTours(root);
      if (options.json) return console.log(JSON.stringify(tours, null, 2));
      if (!tours.length) console.log('No tours.');
      for (const item of tours) console.log(`  ${item.id}  ${item.status.padEnd(5)}  ${item.stepCount} steps  ${item.title}  (${item.targetKey})`);
    });

  tour
    .command('delete <tour-id>')
    .description('Delete a tour')
    .action(async (tourId: string) => {
      const { root } = await context(agent);
      await deleteTour(root, tourId);
      console.log(`Deleted tour ${tourId}`);
    });
}

interface BodyOptions {
  body?: string;
  bodyFile?: string;
}

async function readBody(options: BodyOptions): Promise<string> {
  if (options.bodyFile) return readFile(options.bodyFile, 'utf8');
  if (options.body === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }
  return options.body ?? '';
}

function print(json: boolean | undefined, data: unknown, message: string): void {
  console.log(json ? JSON.stringify(data, null, 2) : message);
}

async function closeThread(agent: Command, threadId: string, status: ThreadStatus, note?: string): Promise<void> {
  const { root, target } = await context(agent);
  const thread = await updateStore(root, target.key, (data) => {
    if (note) addReply(data, threadId, author(agent), note);
    return setThreadStatus(data, threadId, status, note ?? null);
  });
  console.log(`${status === 'resolved' ? 'Resolved' : 'Dismissed'} ${thread.id.slice(0, 8)}`);
}

async function context(agent: Command): Promise<AgentContext> {
  const root = await findRepoRoot(process.cwd());
  const explicit = agent.opts<{ target?: string }>().target;
  if (explicit) return { root, target: parseTarget(explicit) };
  const instance = await findInstance(root);
  return { root, target: parseTarget(instance?.ref) };
}

function author(agent: Command): Author {
  return { name: agent.opts<{ author: string }>().author, type: 'agent' };
}

function toJson(thread: Thread) {
  return {
    ...thread,
    filePath: thread.kind === 'general' ? GENERAL_FILE_PATH : thread.filePath,
  };
}

function formatThread(thread: Thread): string {
  const location =
    thread.kind === 'general'
      ? '(general)'
      : thread.kind === 'file'
        ? `${thread.filePath} (file)`
        : `${thread.filePath}:${thread.startLine}${thread.endLine !== thread.startLine ? `-${thread.endLine}` : ''} (${thread.side})`;
  const first = thread.comments[0];
  const summary = first ? first.body.split('\n')[0].slice(0, 100) : '';
  const replies = thread.comments.length > 1 ? ` [+${thread.comments.length - 1} replies]` : '';
  return `  ${thread.id.slice(0, 8)}  ${thread.status.padEnd(9)} ${location}  ${first?.author.name ?? ''}: ${summary}${replies}`;
}
