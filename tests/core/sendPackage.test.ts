import { chmod, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localBranchExists } from '../../src/core/repo';
import { previewPackage, pushPackage, sendPackage } from '../../src/core/sendPackage';
import type { CoreSettings, RunContext } from '../../src/core/types';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

let repo: TmpRepo;
let backupDir: string;
let events: { step: string; status: string }[];

async function setup(conflict = false): Promise<void> {
  repo = await createRepo();
  backupDir = await mkdtemp(join(tmpdir(), 'branchflow-pkg-'));
  events = [];
  await repo.commit('shared.txt', 'original\n', 'shared');
  await repo.git('push', '-q', 'origin', 'main');
  await repo.git('checkout', '-q', '-b', 'develop');
  await repo.commit('dev.txt', 'dev\n', 'dev only');
  if (conflict) await repo.commit('shared.txt', 'dev\n', 'dev edits shared');
  await repo.git('push', '-q', '-u', 'origin', 'develop');
  await repo.git('checkout', '-q', 'main');
  await repo.git('checkout', '-q', '-b', 'feature/minha');
  await repo.commit('mine.txt', 'mine\n', 'mine only');
  if (conflict) await repo.commit('shared.txt', 'mine\n', 'mine edits shared');
}

function ctx(extra: Partial<RunContext> = {}, settings: Partial<CoreSettings> = {}): RunContext {
  return {
    root: repo.work,
    settings: { baseBranch: 'master_hotfix', remote: 'origin', backupFolder: backupDir, backupsToKeep: 3, ...settings },
    reporter: (e) => events.push({ step: e.step, status: e.status }),
    ...extra,
  };
}

const head = async () => (await repo.git('rev-parse', 'HEAD')).stdout.trim();
const current = async () => (await repo.git('branch', '--show-current')).stdout.trim();
const branches = async () => (await repo.git('branch', '--format=%(refname:short)')).stdout.trim().split('\n').sort();
const exists = (p: string) => stat(p).then(() => true, () => false);
const gitPath = async (p: string) => join(repo.work, (await repo.git('rev-parse', '--git-path', p)).stdout.trim());
const show = async (rev: string, file: string) => (await repo.git('show', `${rev}:${file}`)).stdout;

async function expectUntouched(before: string, branchesBefore: string[]): Promise<void> {
  expect(await current()).toBe('feature/minha');
  expect(await head()).toBe(before);
  expect((await repo.git('status', '--porcelain')).stdout.trim()).toBe('');
  expect(await exists(await gitPath('MERGE_HEAD'))).toBe(false);
  expect(await branches()).toEqual(branchesBefore);
}

afterEach(async () => {
  await repo.cleanup();
  await rm(backupDir, { recursive: true, force: true });
});

describe('sendPackage: sucesso', () => {
  beforeEach(() => setup());

  it('cria a intermediária sobre o destino, mescla e volta à branch original', async () => {
    const before = await head();
    const r = await sendPackage(ctx(), { target: 'develop', name: 'pacote_x', strategy: 'none' });
    expect(r).toMatchObject({ kind: 'success', branch: 'pacote_x', pushed: false });
    expect((await repo.git('log', '-1', '--format=%s', 'pacote_x')).stdout.trim()).toBe(
      'Merge de feature/minha em pacote_x',
    );
    expect((await repo.git('rev-parse', 'pacote_x^1')).stdout.trim()).toBe(
      (await repo.git('rev-parse', 'origin/develop')).stdout.trim(),
    );
    expect(await show('pacote_x', 'mine.txt')).toBe('mine\n');
    expect(await show('pacote_x', 'dev.txt')).toBe('dev\n');
    expect(await current()).toBe('feature/minha');
    expect(await head()).toBe(before);
    if (r.kind === 'success') expect(r.backupPath).toContain(join(backupDir, 'merge'));
    expect(events.filter((e) => e.status === 'done').map((e) => e.step)).toEqual(['fetch', 'backup', 'apply']);
  });

  it('previewPackage lista os arquivos contra o destino', async () => {
    expect(await previewPackage(ctx(), 'develop')).toMatchObject({ files: [{ path: 'mine.txt', status: 'A' }] });
    expect((await previewPackage(ctx(), 'nao-existe')).blocked?.reason).toBe('remote-branch-missing');
  });

  it('destino com barra funciona de ponta a ponta', async () => {
    await repo.git('push', '-q', 'origin', 'develop:refs/heads/release/1.0');
    const r = await sendPackage(ctx(), { target: 'release/1.0', name: 'pacote_rel', strategy: 'none' });
    expect(r.kind).toBe('success');
    expect(await localBranchExists(repo.work, 'pacote_rel')).toBe(true);
  });
});

describe('sendPackage: conflito', () => {
  beforeEach(() => setup(true));

  it('sem estratégia devolve conflict e não deixa rastro', async () => {
    const before = await head();
    const b = await branches();
    const r = await sendPackage(ctx(), { target: 'develop', name: 'pacote_x', strategy: 'none' });
    expect(r).toMatchObject({ kind: 'conflict', conflictedFiles: ['shared.txt'] });
    await expectUntouched(before, b);
  });

  it('"prevalece a sua" fica com a sua versão e "prevalece o destino" com a do destino', async () => {
    expect((await sendPackage(ctx(), { target: 'develop', name: 'p_mine', strategy: 'mine' })).kind).toBe('success');
    expect((await sendPackage(ctx(), { target: 'develop', name: 'p_dest', strategy: 'base' })).kind).toBe('success');
    expect(await show('p_mine', 'shared.txt')).toBe('mine\n');
    expect(await show('p_dest', 'shared.txt')).toBe('dev\n');
  });
});

describe('sendPackage: bloqueios antes de criar qualquer coisa', () => {
  beforeEach(() => setup());

  const run = (name: string, target = 'develop') => sendPackage(ctx(), { target, name, strategy: 'none' });

  it('nome já existente local, existente no remoto ou inválido', async () => {
    const before = await head();
    const b = await branches();
    for (const name of ['main', 'develop', 'a b']) {
      const r = await run(name);
      expect(r.kind).toBe('error');
      if (r.kind === 'error') expect(r.message.length).toBeGreaterThan(5);
    }
    await expectUntouched(before, b);
  });

  it('destino inexistente, árvore suja e HEAD destacado', async () => {
    const b = await branches();
    expect(await run('pacote_x', 'nao-existe')).toMatchObject({ kind: 'blocked', reason: 'remote-branch-missing' });
    await writeFile(join(repo.work, 'mine.txt'), 'sujo\n');
    expect(await run('pacote_x')).toMatchObject({ kind: 'blocked', reason: 'dirty-tree' });
    await repo.git('checkout', '-q', '--', 'mine.txt');
    expect(await branches()).toEqual(b);
    await repo.git('checkout', '-q', '--detach');
    expect(await run('pacote_x')).toMatchObject({ kind: 'blocked', reason: 'detached-head' });
  });
});

describe('sendPackage: cancelar', () => {
  beforeEach(() => setup());

  it('cancelar durante o merge apaga a intermediária e volta à branch original', async () => {
    const hook = await gitPath('hooks/pre-merge-commit');
    await writeFile(hook, '#!/bin/sh\nsleep 5\n');
    await chmod(hook, 0o755);
    const before = await head();
    const b = await branches();
    const ac = new AbortController();
    const pending = sendPackage(ctx({ signal: ac.signal }), { target: 'develop', name: 'pacote_x', strategy: 'none' });
    setTimeout(() => ac.abort(), 700);
    expect((await pending).kind).toBe('cancelled');
    await expectUntouched(before, b);
  });
});

describe('pushPackage', () => {
  beforeEach(() => setup());

  it('envia a branch ao remoto', async () => {
    await sendPackage(ctx(), { target: 'develop', name: 'pacote_x', strategy: 'none' });
    const r = await pushPackage(ctx(), 'pacote_x');
    expect(r).toMatchObject({ kind: 'success', branch: 'pacote_x', pushed: true });
    expect((await repo.git('ls-remote', '--heads', 'origin', 'pacote_x')).stdout).toContain('refs/heads/pacote_x');
    expect(await current()).toBe('feature/minha');
  });

  it('falha no push devolve erro e a branch continua local', async () => {
    await sendPackage(ctx(), { target: 'develop', name: 'pacote_x', strategy: 'none' });
    await rm(repo.origin, { recursive: true, force: true });
    const r = await pushPackage(ctx(), 'pacote_x');
    expect(r.kind).toBe('error');
    expect(await localBranchExists(repo.work, 'pacote_x')).toBe(true);
    expect(await current()).toBe('feature/minha');
    expect((await readdir(backupDir)).length).toBeGreaterThan(0);
  });
});
