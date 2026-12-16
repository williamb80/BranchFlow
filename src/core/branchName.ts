import { runGit } from './git';
import { localBranchExists, remoteBranchExists } from './repo';

export type NameCheck =
  | { ok: true }
  | {
      ok: false;
      reason: 'empty' | 'spaces' | 'invalid-chars' | 'invalid-edge' | 'exists-local' | 'exists-remote';
      message: string;
    };

const pad = (n: number): string => String(n).padStart(2, '0');

/** pacote_<destino>_<yyyy_MM_dd_HH_mm>; barras do destino viram hífen. */
export function defaultPackageName(target: string, now: Date): string {
  const stamp = `${now.getFullYear()}_${pad(now.getMonth() + 1)}_${pad(now.getDate())}_${pad(now.getHours())}_${pad(now.getMinutes())}`;
  return `pacote_${target.replace(/\//g, '-')}_${stamp}`;
}

const fail = (reason: Exclude<NameCheck, { ok: true }>['reason'], message: string): NameCheck => ({
  ok: false,
  reason,
  message,
});

export async function validateBranchName(root: string, remote: string, name: string): Promise<NameCheck> {
  if (name.trim() === '') return fail('empty', 'Informe um nome para a branch.');
  if (/\s/.test(name)) return fail('spaces', 'O nome não pode ter espaços.');
  if (/[~^:?*[\\\x00-\x1f\x7f]/.test(name) || name.includes('..') || name.includes('@{')) {
    return fail('invalid-chars', 'O nome tem caracteres proibidos (~ ^ : ? * [ \\ ..).');
  }
  if (/^[/.-]/.test(name) || /[/.]$/.test(name) || name.endsWith('.lock')) {
    return fail('invalid-edge', 'O nome não pode começar com / . - nem terminar com / . ou .lock.');
  }
  const ref = await runGit(root, ['check-ref-format', '--branch', name]);
  if (ref.code !== 0) return fail('invalid-chars', 'O git não aceita esse nome de branch.');
  if (await localBranchExists(root, name)) return fail('exists-local', 'Já existe uma branch local com esse nome.');
  if (await remoteBranchExists(root, remote, name)) {
    return fail('exists-remote', `Já existe uma branch ${remote}/${name} no remoto.`);
  }
  return { ok: true };
}
