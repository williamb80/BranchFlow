import { chmod, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CoreSettings, RunContext } from '../../src/core/types';
import { previewUpdate, updateLocal } from '../../src/core/updateLocal';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

let repo: TmpRepo;
let backupDir: string;
let events: { step: string; status: string }[];

async function setup(conflict = false): Promise<void> {
  repo = await createRepo();
  backupDir = await mkdtemp(join(tmpdir(), 'branchflow-upd-'));
  events = [];
  await repo.commit('shared.txt', 'original\n', 'shared');
  await repo.git('push', '-q', 'origin', 'main');
  await repo.git('checkout', '-q', '-b', 'master_hotfix');
  await repo.commit('base.txt', 'base\n', 'base only');
  if (conflict) await repo.commit('shared.txt', 'base\n', 'base edits shared');
  await repo.git('push', '-q', '-u', 'origin', 'master_hotfix');
  await repo.git('checkout', '-q', 'main');
  await repo.git('checkout', '-q', '-b', 'minha');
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
const exists = (p: string) => stat(p).then(() => true, () => false);
const gitPath = async (p: string) => join(repo.work, (await repo.git('rev-parse', '--git-path', p)).stdout.trim());

async function expectRestored(before: string): Promise<void> {
  expect((await repo.git('status', '--porcelain')).stdout.trim()).toBe('');
  expect(await head()).toBe(before);
  expect(await exists(await gitPath('MERGE_HEAD'))).toBe(false);
  expect(await exists(await gitPath('rebase-merge'))).toBe(false);
  expect(await exists(await gitPath('rebase-apply'))).toBe(false);
}

afterEach(async () => {
  await repo.cleanup();
  await rm(backupDir, { recursive: true, force: true });
});

describe('bloqueios', () => {
  beforeEach(() => setup());

  it('árvore suja bloqueia e lista os arquivos, sem alterar nada', async () => {
    await writeFile(join(repo.work, 'mine.txt'), 'sujo\n');
    const before = await head();
    const r = await updateLocal(ctx(), { method: 'merge', strategy: 'none' });
    expect(r).toMatchObject({ kind: 'blocked', reason: 'dirty-tree', files: ['mine.txt'] });
    expect(await head()).toBe(before);
  });

  it('HEAD destacado bloqueia', async () => {
    await repo.git('checkout', '-q', '--detach');
    expect(await updateLocal(ctx(), { method: 'merge', strategy: 'none' })).toMatchObject({
      kind: 'blocked',
      reason: 'detached-head',
    });
  });

  it('estar na própria base bloqueia', async () => {
    await repo.git('checkout', '-q', 'master_hotfix');
    expect(await updateLocal(ctx(), { method: 'rebase', strategy: 'none' })).toMatchObject({
      kind: 'blocked',
      reason: 'on-base',
    });
  });

  it('base ausente no remoto bloqueia', async () => {
    const r = await updateLocal(ctx({}, { baseBranch: 'nao-existe' }), { method: 'merge', strategy: 'none' });
    expect(r).toMatchObject({ kind: 'blocked', reason: 'remote-branch-missing' });
  });

  it('remoto inexistente vira erro, sem lançar exceção', async () => {
    const r = await updateLocal(ctx({}, { remote: 'xyz' }), { method: 'merge', strategy: 'none' });
    expect(r.kind).toBe('error');
  });

  it('previewUpdate lista os arquivos diferentes e o bloqueio', async () => {
    expect(await previewUpdate(ctx())).toMatchObject({ files: [{ path: 'mine.txt', status: 'A' }] });
    await writeFile(join(repo.work, 'x.txt'), 'x');
    const p = await previewUpdate(ctx());
    expect(p.blocked?.reason).toBe('dirty-tree');
    expect(p.files).toEqual([]);
  });
});

describe('sem conflito', () => {
  beforeEach(() => setup());

  it('merge: traz a base, cria commit de merge e gera backup em merge/', async () => {
    const before = await head();
    const r = await updateLocal(ctx(), { method: 'merge', strategy: 'none' });
    expect(r.kind).toBe('success');
    if (r.kind !== 'success') return;
    expect(r.before).toBe(before);
    expect(r.after).toBe(await head());
    expect(await exists(join(repo.work, 'base.txt'))).toBe(true);
    expect((await repo.git('rev-list', '--parents', '-n1', 'HEAD')).stdout.trim().split(' ')).toHaveLength(3);
    expect(r.backupPath).toContain(join(backupDir, 'merge'));
    expect(await exists(r.backupPath!)).toBe(true);
  });

  it('rebase: histórico linear sobre a base e backup em rebase/', async () => {
    const before = await head();
    const r = await updateLocal(ctx(), { method: 'rebase', strategy: 'none' });
    expect(r.kind).toBe('success');
    if (r.kind !== 'success') return;
    expect(r.before).toBe(before);
    expect(r.after).not.toBe(before);
    expect((await repo.git('merge-base', '--is-ancestor', 'origin/master_hotfix', 'HEAD')).code).toBe(0);
    expect((await repo.git('rev-list', '--merges', 'origin/master_hotfix..HEAD')).stdout.trim()).toBe('');
    expect(r.backupPath).toContain(join(backupDir, 'rebase'));
  });

  it('reporter recebe fetch, backup e apply em ordem, com start e done', async () => {
    await updateLocal(ctx(), { method: 'merge', strategy: 'none' });
    expect(events).toEqual([
      { step: 'fetch', status: 'start' },
      { step: 'fetch', status: 'done' },
      { step: 'backup', status: 'start' },
      { step: 'backup', status: 'done' },
      { step: 'apply', status: 'start' },
      { step: 'apply', status: 'done' },
    ]);
  });

  it('mantém só os 3 backups mais recentes do tipo', async () => {
    for (let s = 1; s <= 4; s++) {
      const now = () => new Date(2026, 11, 16, 10, 0, s);
      expect((await updateLocal(ctx({ now }), { method: 'merge', strategy: 'none' })).kind).toBe('success');
    }
    expect((await readdir(join(backupDir, 'merge'))).sort()).toEqual([
      '2026_12_16_10_00_02.zip',
      '2026_12_16_10_00_03.zip',
      '2026_12_16_10_00_04.zip',
    ]);
  });
});

describe('sem diferenças', () => {
  it('atualiza sem gerar backup', async () => {
    repo = await createRepo();
    backupDir = await mkdtemp(join(tmpdir(), 'branchflow-upd-'));
    events = [];
    await repo.git('checkout', '-q', '-b', 'master_hotfix');
    await repo.commit('base.txt', 'base\n', 'base only');
    await repo.git('push', '-q', '-u', 'origin', 'master_hotfix');
    await repo.git('checkout', '-q', 'main');
    const r = await updateLocal(ctx(), { method: 'merge', strategy: 'none' });
    expect(r.kind).toBe('success');
    if (r.kind === 'success') expect(r.backupPath).toBeUndefined();
    expect(await readdir(backupDir)).toEqual([]);
  });
});

describe('conflito', () => {
  beforeEach(() => setup(true));

  for (const method of ['merge', 'rebase'] as const) {
    it(`${method}: sem estratégia devolve conflict e restaura tudo`, async () => {
      const before = await head();
      const r = await updateLocal(ctx(), { method, strategy: 'none' });
      expect(r).toMatchObject({ kind: 'conflict', conflictedFiles: ['shared.txt'] });
      if (r.kind === 'conflict') expect(r.backupPath).toBeDefined();
      await expectRestored(before);
    });

    it(`${method}: "prevalece a base" fica com a versão da base`, async () => {
      const r = await updateLocal(ctx(), { method, strategy: 'base' });
      expect(r.kind).toBe('success');
      expect(await readFile(join(repo.work, 'shared.txt'), 'utf8')).toBe('base\n');
    });

    it(`${method}: "prevalece a sua" fica com a sua versão`, async () => {
      const r = await updateLocal(ctx(), { method, strategy: 'mine' });
      expect(r.kind).toBe('success');
      expect(await readFile(join(repo.work, 'shared.txt'), 'utf8')).toBe('mine\n');
    });
  }
});

describe('cancelar', () => {
  beforeEach(() => setup());

  it('cancelar durante o merge restaura o estado', async () => {
    const hook = await gitPath('hooks/pre-merge-commit');
    await writeFile(hook, '#!/bin/sh\nsleep 5\n');
    await chmod(hook, 0o755);
    const before = await head();
    const ac = new AbortController();
    const pending = updateLocal(ctx({ signal: ac.signal }), { method: 'merge', strategy: 'none' });
    setTimeout(() => ac.abort(), 700);
    const r = await pending;
    expect(r.kind).toBe('cancelled');
    await expectRestored(before);
  });
});
