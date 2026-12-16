import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runGit, type GitResult } from '../../src/core/git';

export interface TmpRepo {
  work: string;
  origin: string;
  git(...args: string[]): Promise<GitResult>;
  commit(file: string, content: string, msg: string): Promise<string>;
  cleanup(): Promise<void>;
}

/** Cria um origin bare + um clone `work`, com a branch `main` já enviada. */
export async function createRepo(): Promise<TmpRepo> {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'branchflow-repo-')));
  const origin = join(base, 'origin.git');
  const work = join(base, 'work');
  await mkdir(origin);
  await mkdir(work);

  const must = async (cwd: string, ...args: string[]): Promise<GitResult> => {
    const r = await runGit(cwd, args);
    if (r.code !== 0) throw new Error(`git ${args.join(' ')} falhou: ${r.stderr}`);
    return r;
  };

  await must(origin, 'init', '--bare', '-q', '-b', 'main');
  await must(work, 'init', '-q', '-b', 'main');
  await must(work, 'config', 'user.name', 'BranchFlow Test');
  await must(work, 'config', 'user.email', 'test@branchflow.local');
  await must(work, 'config', 'commit.gpgsign', 'false');
  await must(work, 'remote', 'add', 'origin', origin);

  const repo: TmpRepo = {
    work,
    origin,
    git: (...args) => runGit(work, args),
    async commit(file, content, msg) {
      const full = join(work, file);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content, 'utf8');
      await must(work, 'add', '-A');
      await must(work, 'commit', '-q', '-m', msg);
      return (await must(work, 'rev-parse', 'HEAD')).stdout.trim();
    },
    cleanup: () => rm(base, { recursive: true, force: true }),
  };

  await repo.commit('README.md', 'inicio\n', 'initial');
  await must(work, 'push', '-q', '-u', 'origin', 'main');
  return repo;
}
