import { createBackup, pruneBackups } from './backup';
import { validateBranchName } from './branchName';
import { runGit } from './git';
import { preflight } from './preflight';
import { diffFiles, resolveRepo, type DiffEntry } from './repo';
import { COMMON_ARGS, strategyArgs, type Strategy } from './strategy';
import type { BlockedResult, OperationResult, RunContext } from './types';
import { abortInProgress, conflictedFiles } from './updateLocal';

/** Arquivos diferentes entre `<remote>/<target>` e o HEAD, depois de atualizar as referências. */
export async function previewPackage(
  ctx: RunContext,
  target: string,
): Promise<{ blocked?: BlockedResult; files: DiffEntry[] }> {
  const { root, settings, signal } = ctx;
  const blocked = await preflight(root, settings.remote, target, { signal });
  if (blocked) return { blocked, files: [] };
  return { files: await diffFiles(root, `${settings.remote}/${target}`) };
}

/**
 * Cria a branch intermediária a partir de `<remote>/<target>`, mescla a branch atual nela
 * e volta à branch original. Qualquer falha desfaz tudo (a intermediária some).
 */
export async function sendPackage(
  ctx: RunContext,
  opts: { target: string; name: string; strategy: Strategy },
): Promise<OperationResult> {
  const { root, settings, reporter, signal } = ctx;
  const { target, name, strategy } = opts;
  const ref = `${settings.remote}/${target}`;
  let backupPath: string | undefined;
  let original = '';
  let created = false;
  let baseSha = '';

  const rollback = async (): Promise<void> => {
    if (!created) return;
    await abortInProgress(root, 'merge', baseSha);
    await runGit(root, ['checkout', '-f', original]);
    await runGit(root, ['branch', '-D', name]);
    created = false;
  };

  try {
    const blocked = await preflight(root, settings.remote, target, { signal, reporter });
    if (blocked) return blocked;

    const check = await validateBranchName(root, settings.remote, name);
    if (!check.ok) return { kind: 'error', message: check.message };
    if (signal?.aborted) return { kind: 'cancelled' };

    const info = await resolveRepo(root);
    original = info!.branch!; // preflight garante repositório e branch (não destacado)
    const sourceSha = info!.headSha;

    reporter({ step: 'backup', status: 'start' });
    const backup = await createBackup({
      root,
      kind: 'merge',
      ref,
      backupFolder: settings.backupFolder,
      now: ctx.now?.(),
    });
    backupPath = backup?.zipPath;
    reporter({ step: 'backup', status: 'done', detail: backupPath ?? 'dispensado (sem diferenças)' });
    if (signal?.aborted) return { kind: 'cancelled', backupPath };

    reporter({ step: 'apply', status: 'start', detail: `git checkout -b ${name} ${ref}` });
    const co = await runGit(root, ['checkout', '-b', name, ref]);
    if (co.code !== 0) {
      reporter({ step: 'apply', status: 'fail', detail: co.stderr.trim() });
      return { kind: 'error', message: co.stderr.trim() || 'Não foi possível criar a branch intermediária.', backupPath };
    }
    created = true;
    baseSha = (await runGit(root, ['rev-parse', 'HEAD'])).stdout.trim();

    const merge = await runGit(
      root,
      [
        'merge',
        sourceSha,
        ...COMMON_ARGS,
        ...strategyArgs('package', strategy),
        '--no-ff',
        '--no-edit',
        '-m',
        `Merge de ${original} em ${name}`,
      ],
      { signal },
    );
    if (merge.aborted || merge.code !== 0) {
      const files = merge.aborted ? [] : await conflictedFiles(root); // antes do --abort
      await rollback();
      reporter({ step: 'apply', status: 'fail', detail: merge.aborted ? 'cancelado' : files.length ? 'conflito' : merge.stderr.trim() });
      if (merge.aborted) return { kind: 'cancelled', backupPath };
      if (files.length > 0) return { kind: 'conflict', conflictedFiles: files, backupPath };
      return { kind: 'error', message: merge.stderr.trim() || 'O merge falhou.', backupPath };
    }

    const back = await runGit(root, ['checkout', original]);
    if (back.code !== 0) {
      await rollback();
      reporter({ step: 'apply', status: 'fail', detail: back.stderr.trim() });
      return { kind: 'error', message: back.stderr.trim() || `Não foi possível voltar para ${original}.`, backupPath };
    }
    created = false; // concluído: a intermediária fica
    reporter({ step: 'apply', status: 'done' });

    if (backup) await pruneBackups(settings.backupFolder, 'merge', settings.backupsToKeep);
    return { kind: 'success', backupPath, branch: name, pushed: false };
  } catch (e) {
    await rollback();
    if (signal?.aborted) return { kind: 'cancelled', backupPath };
    return { kind: 'error', message: (e as Error).message, backupPath };
  }
}

/** Envia a branch ao remoto (`git push -u`). Só deve ser chamada depois da confirmação do usuário. */
export async function pushPackage(ctx: RunContext, branch: string): Promise<OperationResult> {
  const { root, settings, reporter, signal } = ctx;
  reporter({ step: 'push', status: 'start', detail: `git push -u ${settings.remote} ${branch}` });
  try {
    const r = await runGit(root, ['push', '-u', settings.remote, branch], { signal });
    if (r.aborted) {
      reporter({ step: 'push', status: 'fail', detail: 'cancelado' });
      return { kind: 'cancelled' };
    }
    if (r.code !== 0) {
      reporter({ step: 'push', status: 'fail', detail: r.stderr.trim() });
      return { kind: 'error', message: r.stderr.trim() || 'O push falhou. A branch continua apenas local.' };
    }
    reporter({ step: 'push', status: 'done' });
    return { kind: 'success', branch, pushed: true };
  } catch (e) {
    return { kind: 'error', message: (e as Error).message };
  }
}
