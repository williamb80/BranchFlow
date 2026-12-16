import { spawn } from 'node:child_process';

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  aborted: boolean;
}

export interface GitOptions {
  signal?: AbortSignal;
  input?: string;
}

export class GitNotFoundError extends Error {
  constructor(gitPath: string) {
    super(`Git não encontrado ("${gitPath}"). Instale o git e garanta que ele esteja no PATH.`);
    this.name = 'GitNotFoundError';
  }
}

let gitPath = 'git';

/** Define o executável do git (usado em testes e na futura configuração `git.path`). */
export function setGitPath(path: string | undefined): void {
  gitPath = path && path.trim() !== '' ? path : 'git';
}

/**
 * Executa o git sem shell, com argumentos em lista.
 * Nunca lança por código de saída diferente de zero; só lança GitNotFoundError
 * se o executável não existe. Nunca espera entrada do usuário.
 */
export function runGit(cwd: string, args: string[], opts: GitOptions = {}): Promise<GitResult> {
  return new Promise<GitResult>((resolve, reject) => {
    const { signal } = opts;
    if (signal?.aborted) {
      resolve({ code: -1, stdout: '', stderr: '', aborted: true });
      return;
    }

    const posix = process.platform !== 'win32';
    const child = spawn(gitPath, ['-c', 'core.quotepath=false', ...args], {
      cwd,
      windowsHide: true,
      detached: posix, // grupo próprio: permite matar o git e os processos filhos juntos
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_EDITOR: 'true',
        LC_ALL: 'C',
        // ssh nunca pergunta senha/confirmação (no Windows ele teria um console oculto para isso)
        GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes',
      },
    });

    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;

    const finish = (result: GitResult): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    let aborting = false;
    const onAbort = (): void => {
      aborting = true;
      const kill = (sig: NodeJS.Signals): void => {
        try {
          if (posix && child.pid) process.kill(-child.pid, sig);
          else child.kill(sig);
        } catch {
          child.kill(sig);
        }
      };
      kill('SIGTERM');
      // Só devolve depois que o processo realmente terminou (o chamador vai desfazer o estado do repositório);
      // se ele ignorar o SIGTERM, força; em último caso, não prende o chamador para sempre.
      setTimeout(() => !settled && kill('SIGKILL'), 2000).unref();
      setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish({ code: -1, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), aborted: true });
      }, 5000).unref();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));

    child.on('error', (e: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (e.code === 'ENOENT') reject(new GitNotFoundError(gitPath));
      else reject(e);
    });

    child.on('close', (code) => {
      finish({
        code: aborting ? -1 : (code ?? -1),
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        aborted: aborting,
      });
    });

    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/** Versão do git instalado, ou null se o git não existe. */
export async function gitVersion(): Promise<string | null> {
  try {
    const r = await runGit(process.cwd(), ['--version']);
    return r.code === 0 ? r.stdout.trim() : null;
  } catch (e) {
    if (e instanceof GitNotFoundError) return null;
    throw e;
  }
}
