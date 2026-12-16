import type { Strategy } from './strategy';

export type { Strategy };

export interface CoreSettings {
  baseBranch: string;
  remote: string;
  backupFolder: string;
  backupsToKeep: number;
}

export type StepId = 'fetch' | 'backup' | 'apply' | 'push';

export type Reporter = (e: { step: StepId; status: 'start' | 'done' | 'fail'; detail?: string }) => void;

export interface RunContext {
  root: string;
  settings: CoreSettings;
  reporter: Reporter;
  signal?: AbortSignal;
  now?: () => Date;
}

export type BlockReason = 'not-a-repo' | 'dirty-tree' | 'detached-head' | 'on-base' | 'remote-branch-missing';

export type BlockedResult = { kind: 'blocked'; reason: BlockReason; message: string; files?: string[] };

export type OperationResult =
  | { kind: 'success'; backupPath?: string; branch?: string; pushed?: boolean; before?: string; after?: string }
  | { kind: 'conflict'; conflictedFiles: string[]; backupPath?: string }
  | BlockedResult
  | { kind: 'cancelled'; backupPath?: string }
  | { kind: 'error'; message: string; backupPath?: string };
