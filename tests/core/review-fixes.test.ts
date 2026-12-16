import { afterEach, describe, expect, it } from 'vitest';
import { runGit } from '../../src/core/git';
import { abortInProgress, previewUpdate } from '../../src/core/updateLocal';
import { normalizeGitPath } from '../../src/ext/settings';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

let repo: TmpRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

describe('previewUpdate: quantos commits da base faltam', () => {
  it('branch sem commits próprios, atrás da base → files vazio mas behind > 0', async () => {
    repo = await createRepo();
    await repo.git('checkout', '-q', '-b', 'master_hotfix');
    await repo.commit('base.txt', 'b\n', 'base');
    await repo.git('push', '-q', '-u', 'origin', 'master_hotfix');
    await repo.git('checkout', '-q', '-b', 'vazia', 'main');
    const p = await previewUpdate({
      root: repo.work,
      settings: { baseBranch: 'master_hotfix', remote: 'origin', backupFolder: '/x', backupsToKeep: 3 },
      reporter: () => {},
    });
    expect(p.files).toEqual([]);
    expect(p.behind).toBe(1);
  });
});

describe('abortInProgress', () => {
  it('rebase que já terminou quando o cancelamento chegou: volta ao commit de antes', async () => {
    repo = await createRepo();
    await repo.git('checkout', '-q', '-b', 'master_hotfix');
    await repo.commit('base.txt', 'b\n', 'base');
    await repo.git('checkout', '-q', '-b', 'minha', 'main');
    await repo.commit('mine.txt', 'm\n', 'mine');
    const before = (await repo.git('rev-parse', 'HEAD')).stdout.trim();
    expect((await repo.git('rebase', 'master_hotfix')).code).toBe(0);
    expect((await repo.git('rev-parse', 'HEAD')).stdout.trim()).not.toBe(before);

    await abortInProgress(repo.work, 'rebase', before);

    expect((await repo.git('rev-parse', 'HEAD')).stdout.trim()).toBe(before);
    expect((await repo.git('branch', '--show-current')).stdout.trim()).toBe('minha');
  });
});

describe('runGit', () => {
  it.skipIf(process.platform === 'win32')('ssh nunca pergunta nada: GIT_SSH_COMMAND usa BatchMode', async () => {
    repo = await createRepo();
    const saved = process.env.GIT_SSH_COMMAND;
    delete process.env.GIT_SSH_COMMAND;
    try {
      const r = await runGit(repo.work, ['-c', 'alias.x=!echo "$GIT_SSH_COMMAND"', 'x']);
      expect(r.stdout).toContain('BatchMode=yes');
    } finally {
      if (saved !== undefined) process.env.GIT_SSH_COMMAND = saved;
    }
  });

  it('cancelar só devolve depois que o processo terminou', async () => {
    repo = await createRepo();
    const ac = new AbortController();
    const p = runGit(repo.work, ['-c', 'alias.s=!sleep 5', 's'], { signal: ac.signal });
    setTimeout(() => ac.abort(), 100);
    const t0 = Date.now();
    const r = await p;
    expect(r.aborted).toBe(true);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('normalizeGitPath (configuração git.path)', () => {
  it('texto, lista (primeiro item) e vazio', () => {
    expect(normalizeGitPath('C:\\git\\git.exe')).toBe('C:\\git\\git.exe');
    expect(normalizeGitPath(['/a/git', '/b/git'])).toBe('/a/git');
    expect(normalizeGitPath('')).toBeUndefined();
    expect(normalizeGitPath(null)).toBeUndefined();
    expect(normalizeGitPath([])).toBeUndefined();
  });
});
