import { dirtyFiles, fetchPrune, remoteBranchExists, resolveRepo } from './repo';
import type { BlockedResult, Reporter } from './types';

const blocked = (reason: BlockedResult['reason'], message: string, files?: string[]): BlockedResult => ({
  kind: 'blocked',
  reason,
  message,
  ...(files ? { files } : {}),
});

/**
 * Verificações antes de qualquer alteração, nesta ordem: repositório, HEAD destacado,
 * árvore limpa, estar na base (só se `forbidOnBranch`), fetch + existência da branch no remoto.
 * Falha de rede/remoto no fetch lança GitError (quem chama decide o resultado).
 */
export async function preflight(
  root: string,
  remote: string,
  targetBranch: string,
  opts: { forbidOnBranch?: string; signal?: AbortSignal; reporter?: Reporter } = {},
): Promise<BlockedResult | null> {
  const info = await resolveRepo(root);
  if (!info) return blocked('not-a-repo', 'A pasta não é um repositório git.');
  if (info.branch === null) {
    return blocked('detached-head', 'O repositório está com HEAD destacado. Volte para uma branch e tente de novo.');
  }
  const dirty = await dirtyFiles(info.root);
  if (dirty.length > 0) {
    return blocked('dirty-tree', 'Há alterações não commitadas. Faça commit ou stash antes de continuar.', dirty);
  }
  if (opts.forbidOnBranch && info.branch === opts.forbidOnBranch) {
    return blocked('on-base', `Você está na própria branch base (${opts.forbidOnBranch}). Troque para a sua branch de trabalho.`);
  }

  opts.reporter?.({ step: 'fetch', status: 'start' });
  try {
    await fetchPrune(info.root, remote, opts.signal);
  } catch (e) {
    opts.reporter?.({ step: 'fetch', status: 'fail', detail: (e as Error).message });
    throw e;
  }
  opts.reporter?.({ step: 'fetch', status: 'done' });

  if (!(await remoteBranchExists(info.root, remote, targetBranch))) {
    return blocked('remote-branch-missing', `A branch ${remote}/${targetBranch} não existe no remoto.`);
  }
  return null;
}
