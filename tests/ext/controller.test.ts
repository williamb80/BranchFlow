import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { setGitPath } from '../../src/core/git';
import { localBranchExists } from '../../src/core/repo';
import { BranchFlowController, type ControllerDeps } from '../../src/ext/controller';
import type { PanelState } from '../../src/ext/protocol';
import { normalizeSettings } from '../../src/ext/settings';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

let repo: TmpRepo | undefined;
let backupDir: string;
const extraDirs: string[] = [];

async function setup(opts: { conflict?: boolean; settings?: Record<string, unknown>; folders?: string[] } = {}) {
  repo = await createRepo();
  backupDir = await mkdtemp(join(tmpdir(), 'branchflow-ctl-'));
  const r = repo;
  await r.commit('shared.txt', 'original\n', 'shared');
  await r.git('push', '-q', 'origin', 'main');
  await r.git('checkout', '-q', '-b', 'develop');
  await r.commit('dev.txt', 'dev\n', 'dev only');
  await r.git('push', '-q', '-u', 'origin', 'develop');
  await r.git('checkout', '-q', '-b', 'master_hotfix', 'main');
  await r.commit('base.txt', 'base\n', 'base only');
  if (opts.conflict) await r.commit('shared.txt', 'base\n', 'base edits shared');
  await r.git('push', '-q', '-u', 'origin', 'master_hotfix');
  await r.git('checkout', '-q', 'main');
  await r.git('checkout', '-q', '-b', 'minha');
  await r.commit('mine.txt', 'mine\n', 'mine only');
  if (opts.conflict) await r.commit('shared.txt', 'mine\n', 'mine edits shared');

  const logs: string[] = [];
  const deps: ControllerDeps = {
    folders: () => (opts.folders ?? [r.work]).map((p) => ({ path: p, name: p.split(/[\\/]/).pop()! })),
    settings: () => normalizeSettings({ backupFolder: backupDir, ...opts.settings }),
    log: (l) => logs.push(l),
    now: () => new Date(2026, 11, 16, 10, 0, 0),
  };
  const ctl = new BranchFlowController(deps);
  const seen: PanelState[] = [];
  ctl.onState((s) => seen.push(s));
  return { ctl, seen, logs, r };
}

const head = async () => (await repo!.git('rev-parse', 'HEAD')).stdout.trim();

afterEach(async () => {
  setGitPath(undefined);
  await repo?.cleanup();
  repo = undefined;
  await rm(backupDir, { recursive: true, force: true });
  for (const d of extraDirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('telas iniciais', () => {
  it('git ausente → no-git', async () => {
    const { ctl } = await setup();
    setGitPath('/nao/existe/git');
    await ctl.handle({ type: 'ready' });
    expect(ctl.getState().screen).toBe('no-git');
  });

  it('pasta sem git → not-a-repo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'branchflow-nogit-'));
    extraDirs.push(dir);
    const { ctl } = await setup({ folders: [dir] });
    await ctl.handle({ type: 'ready' });
    expect(ctl.getState().screen).toBe('not-a-repo');
  });

  it('duas pastas → pick-repo, e escolher leva a ready', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'branchflow-nogit-'));
    extraDirs.push(dir);
    const probe = await createRepo();
    const { ctl, r } = await setup({ folders: [dir, probe.work] });
    await ctl.handle({ type: 'ready' });
    const s = ctl.getState();
    expect(s.screen).toBe('pick-repo');
    if (s.screen === 'pick-repo') {
      expect(s.repos.map((x) => x.hasGit)).toEqual([false, true]);
    }
    await probe.cleanup();
    void r;
  });

  it('uma pasta com git, limpa → ready (atualizar)', async () => {
    const { ctl } = await setup();
    await ctl.handle({ type: 'ready' });
    const s = ctl.getState();
    expect(s).toMatchObject({ screen: 'ready', operation: 'update', branch: 'minha', base: 'master_hotfix', method: 'merge', strategy: 'none' });
    if (s.screen === 'ready') expect(s.files).toEqual([{ path: 'mine.txt', status: 'A' }]);
  });

  it('árvore suja → dirty; depois de limpar e atualizar → ready', async () => {
    const { ctl, r } = await setup();
    await writeFile(join(r.work, 'mine.txt'), 'sujo\n');
    await ctl.handle({ type: 'ready' });
    expect(ctl.getState()).toMatchObject({ screen: 'dirty', files: ['mine.txt'] });
    await r.git('checkout', '-q', '--', 'mine.txt');
    await ctl.handle({ type: 'refresh' });
    expect(ctl.getState().screen).toBe('ready');
  });

  it('falha de rede/remoto vira a tela de erro, sem lançar', async () => {
    const { ctl } = await setup({ settings: { remote: 'xyz' } });
    await ctl.handle({ type: 'ready' });
    expect(ctl.getState().screen).toBe('error');
  });
});

describe('estratégia padrão', () => {
  it('"mine" preseleciona; "ask" começa em none', async () => {
    const a = await setup({ settings: { defaultMergeStrategy: 'mine' } });
    await a.ctl.handle({ type: 'ready' });
    expect(a.ctl.getState()).toMatchObject({ screen: 'ready', strategy: 'mine' });
    await repo!.cleanup();
    const b = await setup({ settings: { defaultMergeStrategy: 'ask' } });
    await b.ctl.handle({ type: 'ready' });
    expect(b.ctl.getState()).toMatchObject({ screen: 'ready', strategy: 'none' });
  });
});

describe('executar', () => {
  it('atualizar por merge: passa por running e termina em success', async () => {
    const { ctl, seen } = await setup();
    await ctl.handle({ type: 'ready' });
    await ctl.handle({ type: 'run' });
    expect(seen.some((s) => s.screen === 'running')).toBe(true);
    expect(ctl.getState()).toMatchObject({ screen: 'success', operation: 'update' });
  });

  it('conflito: tela conflict e repositório restaurado', async () => {
    const { ctl } = await setup({ conflict: true });
    await ctl.handle({ type: 'ready' });
    const before = await head();
    await ctl.handle({ type: 'run' });
    expect(ctl.getState()).toMatchObject({ screen: 'conflict', conflictedFiles: ['shared.txt'] });
    expect(await head()).toBe(before);
  });

  it('"prevalece a base" resolve o conflito (setStrategy)', async () => {
    const { ctl } = await setup({ conflict: true });
    await ctl.handle({ type: 'ready' });
    await ctl.handle({ type: 'setStrategy', strategy: 'base' });
    await ctl.handle({ type: 'run' });
    expect(ctl.getState().screen).toBe('success');
  });

  it('duas execuções seguidas rodam uma operação só', async () => {
    const { ctl, seen } = await setup();
    await ctl.handle({ type: 'ready' });
    await Promise.all([ctl.handle({ type: 'run' }), ctl.handle({ type: 'run' })]);
    expect(seen.filter((s) => s.screen === 'success')).toHaveLength(1);
  });

  it('cancelar durante a execução volta a ready com o repositório restaurado', async () => {
    const { ctl, r } = await setup();
    const hook = join(r.work, (await r.git('rev-parse', '--git-path', 'hooks/pre-merge-commit')).stdout.trim());
    await writeFile(hook, '#!/bin/sh\nsleep 5\n');
    await chmod(hook, 0o755);
    await ctl.handle({ type: 'ready' });
    const before = await head();
    const pending = ctl.handle({ type: 'run' });
    setTimeout(() => void ctl.handle({ type: 'cancel' }), 700);
    await pending;
    expect(ctl.getState().screen).toBe('ready');
    expect(await head()).toBe(before);
  });
});

describe('pacote', () => {
  async function toPackage() {
    const env = await setup();
    await env.ctl.handle({ type: 'ready' });
    await env.ctl.handle({ type: 'switchOperation', operation: 'package' });
    return env;
  }

  it('ready de pacote lista destinos, escolhe develop e sugere o nome padrão', async () => {
    const { ctl } = await toPackage();
    const s = ctl.getState();
    expect(s).toMatchObject({
      screen: 'ready',
      operation: 'package',
      target: 'develop',
      packageName: 'pacote_develop_2026_12_16_10_00',
    });
    if (s.screen === 'ready') {
      expect(s.targets).toEqual(['develop', 'main', 'master_hotfix']);
      expect(s.nameCheck).toEqual({ ok: true });
    }
  });

  it('nome inválido bloqueia a execução', async () => {
    const { ctl, r } = await toPackage();
    await ctl.handle({ type: 'setName', name: 'a b' });
    const s = ctl.getState();
    expect(s.screen === 'ready' && s.nameCheck.ok).toBe(false);
    await ctl.handle({ type: 'run' });
    expect(ctl.getState().screen).toBe('ready');
    expect(await localBranchExists(r.work, 'a b')).toBe(false);
  });

  it('run → ask-push; responder "deixar local" → success sem push', async () => {
    const { ctl, r } = await toPackage();
    await ctl.handle({ type: 'run' });
    expect(ctl.getState()).toMatchObject({ screen: 'ask-push', branch: 'pacote_develop_2026_12_16_10_00', target: 'develop' });
    await ctl.handle({ type: 'answerPush', push: false });
    expect(ctl.getState()).toMatchObject({ screen: 'success', operation: 'package', result: { pushed: false } });
    expect(await localBranchExists(r.work, 'pacote_develop_2026_12_16_10_00')).toBe(true);
  });

  it('responder "enviar" → success com pushed verdadeiro', async () => {
    const { ctl, r } = await toPackage();
    await ctl.handle({ type: 'run' });
    await ctl.handle({ type: 'answerPush', push: true });
    expect(ctl.getState()).toMatchObject({ screen: 'success', result: { pushed: true } });
    expect((await r.git('ls-remote', '--heads', 'origin', 'pacote_develop_2026_12_16_10_00')).stdout).toContain('refs/heads/');
  });
});
