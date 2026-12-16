import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultPackageName, validateBranchName } from '../../src/core/branchName';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

describe('defaultPackageName', () => {
  it('monta pacote_<destino>_<yyyy_MM_dd_HH_mm>', () => {
    expect(defaultPackageName('develop', new Date(2026, 11, 16, 14, 5))).toBe('pacote_develop_2026_12_16_14_05');
  });

  it('troca a barra do destino por hífen', () => {
    expect(defaultPackageName('release/1.0', new Date(2026, 0, 2, 3, 4))).toBe('pacote_release-1.0_2026_01_02_03_04');
  });
});

describe('validateBranchName', () => {
  let repo: TmpRepo;

  beforeEach(async () => {
    repo = await createRepo();
    await repo.git('branch', 'local-existente');
    await repo.git('branch', 'so-no-origin');
    await repo.git('push', '-q', 'origin', 'so-no-origin');
    await repo.git('branch', '-D', 'so-no-origin');
  });

  afterEach(async () => {
    await repo.cleanup();
  });

  const check = (name: string) => validateBranchName(repo.work, 'origin', name);

  it('vazio → empty', async () => {
    expect(await check('')).toMatchObject({ ok: false, reason: 'empty' });
    expect(await check('   ')).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('espaços → spaces', async () => {
    expect(await check('a b')).toMatchObject({ ok: false, reason: 'spaces' });
  });

  for (const nome of ['a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', 'a..b']) {
    it(`caracteres proibidos em "${nome}" → invalid-chars`, async () => {
      expect(await check(nome)).toMatchObject({ ok: false, reason: 'invalid-chars' });
    });
  }

  for (const nome of ['/x', 'x/', '.x', 'x.', '-x', 'x.lock']) {
    it(`início/fim inválido em "${nome}" → invalid-edge`, async () => {
      expect(await check(nome)).toMatchObject({ ok: false, reason: 'invalid-edge' });
    });
  }

  it('branch local existente → exists-local', async () => {
    const r = await check('local-existente');
    expect(r).toMatchObject({ ok: false, reason: 'exists-local' });
    if (!r.ok) expect(r.message).toMatch(/já existe/i);
  });

  it('branch existente só no origin → exists-remote', async () => {
    const r = await check('so-no-origin');
    expect(r).toMatchObject({ ok: false, reason: 'exists-remote' });
    if (!r.ok) expect(r.message).toMatch(/já existe/i);
  });

  it('nome válido → ok', async () => {
    expect(await check('pacote_develop_2026_12_16_14_05')).toEqual({ ok: true });
    expect(await check('feature/nova')).toEqual({ ok: true });
  });

  it('toda mensagem de erro está em português e é específica', async () => {
    const msgs = new Set<string>();
    for (const n of ['', 'a b', 'a~b', '/x', 'local-existente', 'so-no-origin']) {
      const r = await check(n);
      if (!r.ok) msgs.add(r.message);
    }
    expect(msgs.size).toBe(6);
  });
});
