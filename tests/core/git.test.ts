import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitNotFoundError, gitVersion, runGit, setGitPath } from '../../src/core/git';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'branchflow-git-'));
});

afterEach(async () => {
  setGitPath(undefined);
  await rm(dir, { recursive: true, force: true });
});

describe('runGit', () => {
  it('devolve código 0 e a versão do git', async () => {
    const r = await runGit(dir, ['--version']);
    expect(r.code).toBe(0);
    expect(r.stdout.startsWith('git version')).toBe(true);
    expect(r.aborted).toBe(false);
  });

  it('não lança quando o git sai com código diferente de zero', async () => {
    const r = await runGit(dir, ['rev-parse', 'HEAD']);
    expect(r.code).not.toBe(0);
  });

  it('lança GitNotFoundError quando o git não existe', async () => {
    setGitPath(join(dir, 'nao-existe', 'git'));
    await expect(runGit(dir, ['--version'])).rejects.toBeInstanceOf(GitNotFoundError);
    expect(await gitVersion()).toBeNull();
  });

  it('gitVersion devolve a versão quando o git existe', async () => {
    expect(await gitVersion()).toMatch(/^git version/);
  });

  it('abortar interrompe um comando longo em menos de 2 s', async () => {
    const ac = new AbortController();
    const start = Date.now();
    const pending = runGit(dir, ['-c', 'alias.dorme=!sleep 5', 'dorme'], { signal: ac.signal });
    setTimeout(() => ac.abort(), 200);
    const r = await pending;
    expect(r.aborted).toBe(true);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('nunca espera entrada: define GIT_TERMINAL_PROMPT=0 e GIT_EDITOR=true', async () => {
    const r = await runGit(dir, ['-c', 'alias.amb=!env', 'amb']);
    expect(r.stdout).toContain('GIT_TERMINAL_PROMPT=0');
    expect(r.stdout).toContain('GIT_EDITOR=true');
  });

  it('fetch contra remoto inexistente falha em menos de 5 s, sem prompt', async () => {
    await runGit(dir, ['init', '-q']);
    const start = Date.now();
    const r = await runGit(dir, ['fetch', 'file:///nao/existe']);
    expect(r.code).not.toBe(0);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
