export type FileStatus = 'added' | 'deleted' | 'modified' | 'renamed' | 'copied';

export type LineType = 'context' | 'add' | 'del';

export interface DiffLine {
  type: LineType;
  content: string;
  oldNo: number | null;
  newNo: number | null;
  noNewline?: boolean;
}

export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  section: string;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  oldPath: string | null;
  status: FileStatus;
  isBinary: boolean;
  isUntracked: boolean;
  oldMode: string | null;
  newMode: string | null;
  additions: number;
  deletions: number;
  hunks: Hunk[];
  hash: string;
}

export type Side = 'old' | 'new';

export type ThreadStatus = 'open' | 'resolved' | 'dismissed';

export type ThreadKind = 'line' | 'file' | 'general';

export type AuthorType = 'user' | 'agent';

export interface Author {
  name: string;
  type: AuthorType;
}

export interface Comment {
  id: string;
  author: Author;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface Thread {
  id: string;
  kind: ThreadKind;
  filePath: string | null;
  side: Side | null;
  startLine: number | null;
  endLine: number | null;
  anchorContent: string[] | null;
  status: ThreadStatus;
  comments: Comment[];
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
  stepId?: string;
}

export interface ViewedEntry {
  hash: string;
  viewedAt: string;
}

export interface StoreData {
  version: 1;
  targetKey: string;
  threads: Thread[];
  viewed: Record<string, ViewedEntry>;
}

export type ViewedState = 'viewed' | 'changed';

export interface TargetInfo {
  key: string;
  label: string;
  description: string;
}

export interface RepoInfo {
  root: string;
  name: string;
  branch: string | null;
}

export interface SessionState {
  repo: RepoInfo;
  target: TargetInfo;
  files: DiffFile[];
  threads: Thread[];
  viewed: Record<string, ViewedState>;
  user: Author;
}

export interface TargetSuggestion {
  key: string;
  label: string;
}

export type TourStepKind = 'code' | 'note';

export interface TourStep {
  id: string;
  kind: TourStepKind;
  title: string;
  body: string;
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  anchorContent: string[] | null;
}

export type TourStatus = 'draft' | 'ready';

export interface Tour {
  id: string;
  title: string;
  body: string;
  targetKey: string;
  status: TourStatus;
  steps: TourStep[];
  threads: Thread[];
  createdAt: string;
  updatedAt: string;
}

export interface TourSummary {
  id: string;
  title: string;
  targetKey: string;
  status: TourStatus;
  stepCount: number;
  openThreads: number;
  createdAt: string;
  updatedAt: string;
}

export interface TourFileSource {
  path: string;
  status: FileStatus | 'unchanged' | 'missing';
  lines: DiffLine[];
  hash: string;
}

export interface TourView {
  tour: Tour;
  repo: RepoInfo;
  target: TargetInfo;
  files: Record<string, TourFileSource>;
}
