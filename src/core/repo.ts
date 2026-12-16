import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { runGit } from './git';

export class GitError extends Error {
  constructor(
    public code: number,
    public stderr: string,
    message?: string,
  ) {
    super(message ?? (stderr.trim() || `git falhou com código ${code}`));
    this.name = 'GitError';
  }
}

export interface RepoInfo {
  root: string;
  /** null = HEAD destacado */
  branch: string | null;
  headSha: string;
}

export type FileStatus = 'M' | 'A' | 'D' | 'T' | 'U';

export interface DiffEntry {
  path: string;
  status: FileStatus;
}

async function must(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  const r = await runGit(cwd, args, { signal });
  if (r.aborted) throw new GitError(-1, '', 'Operação cancelada.');
  if (r.code !== 0) throw new GitError(r.code, r.stderr);
  return r.stdout;
}

/** Raiz do repositório que contém `folder`, ou null se não for um repositório. */
export async function resolveRepo(folder: string): Promise<RepoInfo | null> {
  if (!existsSync(folder)) return null;
  const top = await runGit(folder, ['rev-parse', '--show-toplevel']);
  if (top.code !== 0) return null;
  const root = resolve(top.stdout.trim());

  const br = await runGit(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const branch = br.code === 0 ? br.stdout.trim() : null;

  const head = await runGit(root, ['rev-parse', 'HEAD']);
  return { root, branch, headSha: head.code === 0 ? head.stdout.trim() : '' };
}

/** Arquivos com alterações pendentes (modificados, adicionados, não rastreados). */
export async function dirtyFiles(root: string): Promise<string[]> {
  const out = await must(root, ['status', '--porcelain=v1', '-z', '-uall']);
  const entries = out.split('\0').filter(Boolean);
  const files: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const xy = entry.slice(0, 2);
    files.push(entry.slice(3));
    // renomeado/copiado traz o caminho original no próximo item
    if (xy.includes('R') || xy.includes('C')) i++;
  }
  return files;
}

export async function fetchPrune(root: string, remote: string, signal?: AbortSignal): Promise<void> {
  await must(root, ['fetch', '--prune', remote], signal);
}

/** Branches do remoto, sem o prefixo do remoto, sem HEAD, em ordem alfabética. */
export async function remoteBranches(root: string, remote: string): Promise<string[]> {
  const prefix = `refs/remotes/${remote}/`;
  const out = await must(root, ['for-each-ref', `refs/remotes/${remote}`, '--format=%(refname)']);
  return out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith(prefix))
    .map((l) => l.slice(prefix.length))
    .filter((name) => name !== 'HEAD')
    .sort();
}

export async function remoteBranchExists(root: string, remote: string, branch: string): Promise<boolean> {
  const r = await runGit(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`]);
  return r.code === 0;
}

export async function localBranchExists(root: string, branch: string): Promise<boolean> {
  const r = await runGit(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
  return r.code === 0;
}

/** Arquivos diferentes entre `ref` e o HEAD (a partir do ancestral comum). Renomeações viram D + A. */
export async function diffFiles(root: string, ref: string): Promise<DiffEntry[]> {
  const out = await must(root, ['diff', '--name-status', '-z', '--no-renames', `${ref}...HEAD`]);
  const tokens = out.split('\0').filter(Boolean);
  const entries: DiffEntry[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    entries.push({ status: tokens[i][0] as FileStatus, path: tokens[i + 1] });
  }
  return entries;
}
