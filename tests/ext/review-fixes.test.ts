import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { localBranchExists } from '../../src/core/repo';
import { BranchFlowController } from '../../src/ext/controller';
import { normalizeSettings } from '../../src/ext/settings';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

let repo: TmpRepo | undefined;
let backupDir: string;

async function setup(settings: Record<string, unknown> = {}) {
  repo = await createRepo();
  backupDir = await mkdtemp(join(tmpdir(), 'branchflow-fix-'));
  const r = repo;
  await r.git('checkout', '-q', '-b', 'develop');
  await r.commit('dev.txt', 'dev\n', 'dev');
  await r.git('push', '-q', '-u', 'origin', 'develop');
  await r.git('checkout', '-q', '-b', 'master_hotfix', 'main');
  await r.commit('base.txt', 'base\n', 'base');
  await r.git('push', '-q', '-u', 'origin', 'master_hotfix');
  await r.git('checkout', '-q', '-b', 'minha', 'main');
  await r.commit('mine.txt', 'mine\n', 'mine');
  const ctl = new BranchFlowController({
    folders: () => [{ path: r.work, name: 'work' }],
    settings: () => normalizeSettings({ backupFolder: backupDir, ...settings }),
    log: () => {},
    now: () => new Date(2026, 11, 16, 10, 0, 0),
  });
  return { ctl, r };
}

afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
  await rm(backupDir, { recursive: true, force: true });
});

describe('controller: correções da revisão final', () => {
  it('estado inicial é "loading", não "not-a-repo"', async () => {
    const { ctl } = await setup();
    expect(ctl.getState().screen).toBe('loading');
  });

  it('ready traz o remoto e quantos commits da base faltam', async () => {
    const { ctl } = await setup();
    await ctl.handle({ type: 'ready' });
    const s = ctl.getState();
    if (s.screen !== 'ready') throw new Error(s.screen);
    expect(s.remote).toBe('origin');
    expect(s.behind).toBe(1);
  });

  it('run logo depois de setName usa o nome mais recente, não o antigo', async () => {
    const { ctl, r } = await setup();
    await ctl.handle({ type: 'ready' });
    await ctl.handle({ type: 'switchOperation', operation: 'package' });
    const a = ctl.handle({ type: 'setName', name: 'pacote_novo' });
    const b = ctl.handle({ type: 'run' });
    await Promise.all([a, b]);
    expect(await localBranchExists(r.work, 'pacote_novo')).toBe(true);
    expect(await localBranchExists(r.work, 'pacote_develop_2026_12_16_10_00')).toBe(false);
  });

  it('respostas antigas de setName não sobrescrevem a mais nova', async () => {
    const { ctl } = await setup();
    await ctl.handle({ type: 'ready' });
    await ctl.handle({ type: 'switchOperation', operation: 'package' });
    await Promise.all(['a', 'ab', 'abc'].map((name) => ctl.handle({ type: 'setName', name })));
    const s = ctl.getState();
    if (s.screen !== 'ready') throw new Error(s.screen);
    expect(s.packageName).toBe('abc');
  });

  it('ask-push sobrevive a ready/refresh automáticos (view escondida e reaberta)', async () => {
    const { ctl } = await setup();
    await ctl.handle({ type: 'ready' });
    await ctl.handle({ type: 'switchOperation', operation: 'package' });
    await ctl.handle({ type: 'run' });
    expect(ctl.getState().screen).toBe('ask-push');
    await ctl.handle({ type: 'ready' });
    await ctl.handle({ type: 'refresh', auto: true });
    expect(ctl.getState().screen).toBe('ask-push');
    await ctl.handle({ type: 'dismiss' });
    expect(ctl.getState().screen).toBe('ready');
  });

  it('base inexistente: erro marcado como da aba Atualizar (para poder ir ao pacote)', async () => {
    const { ctl } = await setup({ baseBranch: 'nao_existe' });
    await ctl.handle({ type: 'ready' });
    const s = ctl.getState();
    if (s.screen !== 'error') throw new Error(s.screen);
    expect(s.operation).toBe('update');
    await ctl.handle({ type: 'switchOperation', operation: 'package' });
    expect(ctl.getState().screen).toBe('ready');
  });
});
