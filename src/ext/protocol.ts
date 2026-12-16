import type { NameCheck } from '../core/branchName';
import type { DiffEntry } from '../core/repo';
import type { Strategy } from '../core/strategy';
import type { OperationResult, StepId } from '../core/types';

export type Operation = 'update' | 'package';
export type Method = 'rebase' | 'merge';

export interface StepView {
  id: StepId;
  status: 'pending' | 'active' | 'done' | 'fail';
  detail?: string;
}

export interface RepoChoice {
  root: string;
  name: string;
  branch: string | null;
  clean: boolean;
  hasGit: boolean;
}

export type PanelState =
  | { screen: 'loading' }
  | { screen: 'no-git'; output: string }
  | { screen: 'not-a-repo' }
  | { screen: 'pick-repo'; repos: RepoChoice[] }
  | { screen: 'dirty'; files: string[] }
  | {
      screen: 'ready';
      operation: Operation;
      repo: string;
      branch: string;
      base: string;
      remote: string;
      /** Commits da base que a sua branch ainda não tem (0 = em dia). */
      behind: number;
      targets: string[];
      target?: string;
      packageName: string;
      nameCheck: NameCheck;
      method: Method;
      strategy: Strategy;
      files: DiffEntry[];
      backupFolder: string;
    }
  | { screen: 'running'; operation: Operation; steps: StepView[] }
  | { screen: 'ask-push'; branch: string; target: string; remote: string; backupPath?: string }
  | { screen: 'success'; operation: Operation; remote?: string; result: Extract<OperationResult, { kind: 'success' }> }
  | { screen: 'conflict'; conflictedFiles: string[]; backupPath?: string }
  | { screen: 'error'; message: string; operation?: Operation };

/** Mensagens do webview para o host. */
export type ToHost =
  | { type: 'ready' | 'run' | 'cancel' | 'dismiss' | 'openOutput' | 'openSettings' | 'openScm' | 'openFolder' | 'openGitDownload' }
  | { type: 'refresh'; auto?: boolean }
  | { type: 'selectRepo'; root: string }
  | { type: 'switchOperation'; operation: Operation }
  | { type: 'setMethod'; method: Method }
  | { type: 'setStrategy'; strategy: Strategy }
  | { type: 'setTarget'; target: string }
  | { type: 'setName'; name: string }
  | { type: 'answerPush'; push: boolean }
  | { type: 'copyPath' | 'revealPath'; path: string };

/** Mensagens do host para o webview. */
export type ToWebview = { type: 'state'; state: PanelState };
