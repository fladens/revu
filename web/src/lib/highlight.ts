import { bundledLanguagesInfo, createHighlighter, type BundledLanguage, type Highlighter } from 'shiki';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { DiffFile } from '../../../src/shared/types.ts';

export interface Token {
  content: string;
  style: Record<string, string> | undefined;
}

export interface FileTokens {
  old: Map<number, Token[]>;
  new: Map<number, Token[]>;
}

const MAX_HIGHLIGHT_LINES = 6000;
const MAX_LINE_LENGTH = 2000;
const THEMES = { light: 'github-light-default', dark: 'github-dark-default' } as const;

const EXTRA_EXTENSIONS: Record<string, string> = {
  mjs: 'javascript',
  cjs: 'javascript',
  mts: 'typescript',
  cts: 'typescript',
  h: 'c',
  hpp: 'cpp',
  cc: 'cpp',
  zsh: 'shellscript',
  env: 'dotenv',
  lock: 'yaml',
  svg: 'xml',
  conf: 'ini',
  tf: 'terraform',
  mdx: 'mdx',
};

const FILE_NAMES: Record<string, string> = {
  dockerfile: 'docker',
  makefile: 'make',
  '.gitignore': 'shellscript',
  '.npmrc': 'ini',
  '.editorconfig': 'ini',
};

let languageIndex: Map<string, string> | null = null;

export function languageFor(path: string): string | null {
  if (!languageIndex) {
    languageIndex = new Map();
    for (const info of bundledLanguagesInfo) {
      languageIndex.set(info.id, info.id);
      for (const alias of info.aliases ?? []) languageIndex.set(alias, info.id);
    }
    for (const [ext, id] of Object.entries(EXTRA_EXTENSIONS)) languageIndex.set(ext, id);
  }
  const name = path.split('/').pop()?.toLowerCase() ?? '';
  if (FILE_NAMES[name]) return FILE_NAMES[name];
  if (name.startsWith('dockerfile')) return 'docker';
  if (name.startsWith('.env')) return 'dotenv';
  const ext = name.includes('.') ? name.split('.').pop()! : '';
  return languageIndex.get(ext) ?? null;
}

let highlighterPromise: Promise<Highlighter> | null = null;

function highlighter(): Promise<Highlighter> {
  highlighterPromise ??= createHighlighter({ themes: Object.values(THEMES), langs: [], engine: createJavaScriptRegexEngine() });
  return highlighterPromise;
}

const cache = new Map<string, FileTokens>();
let queue: Promise<unknown> = Promise.resolve();

export function cachedTokens(file: DiffFile): FileTokens | undefined {
  return cache.get(file.hash);
}

export function highlightFile(file: DiffFile): Promise<FileTokens | null> {
  const cached = cache.get(file.hash);
  if (cached) return Promise.resolve(cached);
  const lang = languageFor(file.path);
  const lineCount = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
  if (!lang || file.isBinary || lineCount > MAX_HIGHLIGHT_LINES) return Promise.resolve(null);

  const job = queue.then(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const shiki = await highlighter();
    try {
      await shiki.loadLanguage(lang as BundledLanguage);
    } catch {
      return null;
    }
    const tokens: FileTokens = {
      old: tokenizeSide(shiki, lang, file, 'old'),
      new: tokenizeSide(shiki, lang, file, 'new'),
    };
    cache.set(file.hash, tokens);
    return tokens;
  });
  queue = job.catch(() => null);
  return job;
}

function tokenizeSide(shiki: Highlighter, lang: string, file: DiffFile, side: 'old' | 'new'): Map<number, Token[]> {
  const numbers: number[] = [];
  const contents: string[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const number = side === 'old' ? line.oldNo : line.newNo;
      if (number === null) continue;
      numbers.push(number);
      contents.push(line.content.length > MAX_LINE_LENGTH ? '' : line.content);
    }
  }
  const result = new Map<number, Token[]>();
  if (!numbers.length) return result;
  const { tokens } = shiki.codeToTokens(contents.join("\n"), { lang: lang as BundledLanguage, themes: THEMES, defaultColor: false });
  tokens.forEach((line, index) => {
    if (!contents[index]) return;
    result.set(
      numbers[index],
      line.map((token) => ({ content: token.content, style: token.htmlStyle as Record<string, string> | undefined })),
    );
  });
  return result;
}
