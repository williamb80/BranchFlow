import { rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createBackup, pruneBackups } from './backup';
import { runGit } from './git';
import { preflight } from './preflight';
import { diffFiles, type DiffEntry } from './repo';
import { COMMON_ARGS, strategyArgs, type Strategy } from './strategy';
import type { BlockedResult, OperationResult, RunContext } from './types';

/** Lista de arquivos diferentes em relação à base, depois de atualizar as referências do remoto. */
export async function previewUpdate(ctx: RunContext): Promise<{ blocked?: BlockedResult; files: DiffEntry[] }> {
  const { root, settings, signal } = ctx;
  const blocked = await preflight(root, settings.remote, settings.baseBranch, {
    forbidOnBranch: settings.baseBranch,
    signal,
  });
  if (blocked) return { blocked, files: [] };
  return { files: await diffFiles(root, `${settings.remote}/${settings.baseBranch}`) };
}

/**
 * Desfaz rebase/merge em andamento e garante que o repositório volta ao commit `before`.
 * Se o git foi encerrado à força, `--abort` pode não bastar (sem MERGE_HEAD, ou com index.lock):
 * nesse caso remove o lock e faz `reset --hard before`, seguro porque a árvore estava limpa.
 */
export async function abortInProgress(root: string, method: 'rebase' | 'merge', before: string): Promise<void> {
  await runGit(root, [method, '--abort']);
  const head = (await runGit(root, ['rev-parse', 'HEAD'])).stdout.trim();
  const dirty = (await runGit(root, ['status', '--porcelain'])).stdout.trim() !== '';
  if (head === before && !dirty) return;

  const lock = (await runGit(root, ['rev-parse', '--git-path', 'index.lock'])).stdout.trim();
  if (lock) await rm(isAbsolute(lock) ? lock : join(root, lock), { force: true });
  if (method === 'merge') await runGit(root, ['reset', '--hard', before]);
}

export async function conflictedFiles(root: string): Promise<string[]> {
  const r = await runGit(root, ['diff', '--name-only', '--diff-filter=U']);
  return r.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
}

export async function updateLocal(
  ctx: RunContext,
  opts: { method: 'rebase' | 'merge'; strategy: Strategy },
): Promise<OperationResult> {
  const { root, settings, reporter, signal } = ctx;
  const { method, strategy } = opts;
  const ref = `${settings.remote}/${settings.baseBranch}`;
  const kind = method === 'rebase' ? 'update-rebase' : 'update-merge';
  let backupPath: string | undefined;

  try {
    const blocked = await preflight(root, settings.remote, settings.baseBranch, {
      forbidOnBranch: settings.baseBranch,
      signal,
      reporter,
    });
    if (blocked) return blocked;
    if (signal?.aborted) return { kind: 'cancelled' };

    const before = (await runGit(root, ['rev-parse', 'HEAD'])).stdout.trim();

    reporter({ step: 'backup', status: 'start' });
    const backup = await createBackup({
      root,
      kind: method,
      ref,
      backupFolder: settings.backupFolder,
      now: ctx.now?.(),
    });
    backupPath = backup?.zipPath;
    reporter({ step: 'backup', status: 'done', detail: backupPath ?? 'dispensado (sem diferenças)' });
    if (signal?.aborted) return { kind: 'cancelled', backupPath };

    reporter({ step: 'apply', status: 'start', detail: `git ${method} ${ref}` });
    const r = await runGit(root, [method, ref, ...COMMON_ARGS, ...strategyArgs(kind, strategy)], { signal });
    if (r.aborted) {
      await abortInProgress(root, method, before);
      reporter({ step: 'apply', status: 'fail', detail: 'cancelado' });
      return { kind: 'cancelled', backupPath };
    }
    if (r.code !== 0) {
      const files = await conflictedFiles(root); // antes do --abort: depois dele a lista some
      await abortInProgress(root, method, before);
      reporter({ step: 'apply', status: 'fail', detail: files.length ? 'conflito' : r.stderr.trim() });
      if (files.length > 0) return { kind: 'conflict', conflictedFiles: files, backupPath };
      return { kind: 'error', message: r.stderr.trim() || `git ${method} falhou.`, backupPath };
    }
    reporter({ step: 'apply', status: 'done' });

    if (backup) await pruneBackups(settings.backupFolder, method, settings.backupsToKeep);
    const after = (await runGit(root, ['rev-parse', 'HEAD'])).stdout.trim();
    return { kind: 'success', backupPath, before, after };
  } catch (e) {
    if (signal?.aborted) return { kind: 'cancelled', backupPath };
    return { kind: 'error', message: (e as Error).message, backupPath };
  }
}
