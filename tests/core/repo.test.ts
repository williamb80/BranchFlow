import { mkdir, realpath, rm, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, normalize } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GitError,
  dirtyFiles,
  diffFiles,
  fetchPrune,
  localBranchExists,
  remoteBranchExists,
  remoteBranches,
  resolveRepo,
} from '../../src/core/repo';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

let repo: TmpRepo;

beforeEach(async () => {
  repo = await createRepo();
});

afterEach(async () => {
  await repo.cleanup();
});

describe('resolveRepo', () => {
  it('numa subpasta devolve a raiz do repositório', async () => {
    const sub = join(repo.work, 'src', 'app');
    await mkdir(sub, { recursive: true });
    const info = await resolveRepo(sub);
    expect(info).not.toBeNull();
    expect(normalize(await realpath(info!.root))).toBe(normalize(await realpath(repo.work)));
    expect(info!.branch).toBe('main');
    expect(info!.headSha).toMatch(/^[0-9a-f]{40}$/);
  });

  it('fora de um repositório devolve null', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'branchflow-nogit-'));
    try {
      expect(await resolveRepo(dir)).toBeNull();
      expect(await resolveRepo(join(dir, 'nao-existe'))).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('HEAD destacado devolve branch null', async () => {
    await repo.git('checkout', '-q', '--detach');
    const info = await resolveRepo(repo.work);
    expect(info!.branch).toBeNull();
  });
});

describe('dirtyFiles', () => {
  it('árvore limpa devolve lista vazia', async () => {
    expect(await dirtyFiles(repo.work)).toEqual([]);
  });

  it('lista modificado e não rastreado, sem aspas', async () => {
    await writeFile(join(repo.work, 'README.md'), 'mudou\n');
    await writeFile(join(repo.work, 'relatório final.txt'), 'x');
    const files = await dirtyFiles(repo.work);
    expect(files).toContain('README.md');
    expect(files).toContain('relatório final.txt');
  });
});

describe('remoteBranches', () => {
  it('ordena, mantém barras e nunca devolve HEAD', async () => {
    await repo.git('branch', 'develop');
    await repo.git('branch', 'feature/x');
    await repo.git('push', '-q', 'origin', 'develop', 'feature/x');
    await repo.git('remote', 'set-head', 'origin', 'main');
    expect(await remoteBranches(repo.work, 'origin')).toEqual(['develop', 'feature/x', 'main']);
  });
});

describe('existência de branches', () => {
  it('remoteBranchExists e localBranchExists', async () => {
    expect(await remoteBranchExists(repo.work, 'origin', 'main')).toBe(true);
    expect(await remoteBranchExists(repo.work, 'origin', 'nao-existe')).toBe(false);
    expect(await localBranchExists(repo.work, 'main')).toBe(true);
    expect(await localBranchExists(repo.work, 'nao-existe')).toBe(false);
  });
});

describe('fetchPrune', () => {
  it('remove do local a branch apagada no origin', async () => {
    await repo.git('branch', 'velha');
    await repo.git('push', '-q', 'origin', 'velha');
    expect(await remoteBranchExists(repo.work, 'origin', 'velha')).toBe(true);
    // apaga direto no origin, sem passar pelo clone
    await repo.git('--git-dir', repo.origin, 'branch', '-D', 'velha');
    await fetchPrune(repo.work, 'origin');
    expect(await remoteBranchExists(repo.work, 'origin', 'velha')).toBe(false);
  });

  it('lança GitError quando o remoto não existe', async () => {
    await expect(fetchPrune(repo.work, 'xyz')).rejects.toBeInstanceOf(GitError);
  });
});

describe('diffFiles', () => {
  it('lista modificado, adicionado com acento/espaço e removido', async () => {
    await repo.commit('a.txt', 'um\n', 'a');
    await repo.commit('b.txt', 'dois\n', 'b');
    await repo.git('push', '-q', 'origin', 'main');

    await repo.commit('a.txt', 'um alterado\n', 'altera a');
    await repo.git('rm', '-q', 'b.txt');
    await repo.git('commit', '-q', '-m', 'remove b');
    await repo.commit('ação 1.txt', 'novo\n', 'novo');

    expect(await diffFiles(repo.work, 'origin/main')).toEqual([
      { path: 'a.txt', status: 'M' },
      { path: 'ação 1.txt', status: 'A' },
      { path: 'b.txt', status: 'D' },
    ]);
  });
});
