import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { diffFiles } from './repo';

export type BackupKind = 'rebase' | 'merge';

export interface BackupResult {
  zipPath: string;
  fileCount: number;
}

export function defaultBackupFolder(): string {
  return join(homedir(), 'BranchFlow', 'backup');
}

/**
 * Binário (byte nulo nos primeiros 8 KB): devolve igual.
 * Texto: remove BOM e devolve em UTF-8 sem BOM (UTF-8; se inválido, Windows-1252).
 */
export function normalizeText(bytes: Uint8Array): Uint8Array {
  const limit = Math.min(bytes.length, 8192);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) return bytes;
  }
  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  const body = bytes.subarray(start);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    text = new TextDecoder('windows-1252').decode(body);
  }
  return new TextEncoder().encode(text);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function readWithRetry(path: string, delayMs: number): Promise<Uint8Array | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return new Uint8Array(await readFile(path));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return null;
      const transient = code === 'EBUSY' || code === 'EPERM' || code === 'EMFILE';
      if (!transient || attempt >= 5) {
        throw new Error(`Não foi possível ler "${path}" (arquivo em uso?). Feche-o no editor e tente novamente.`);
      }
      await sleep(delayMs);
    }
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');

function stamp(d: Date): string {
  return `${d.getFullYear()}_${pad(d.getMonth() + 1)}_${pad(d.getDate())}_${pad(d.getHours())}_${pad(d.getMinutes())}_${pad(d.getSeconds())}`;
}

/** Zip com a sua versão dos arquivos diferentes entre `ref` e o HEAD. Devolve null se não há diferenças. */
export async function createBackup(opts: {
  root: string;
  kind: BackupKind;
  ref: string;
  backupFolder: string;
  now?: Date;
  retryDelayMs?: number;
}): Promise<BackupResult | null> {
  const entries = await diffFiles(opts.root, opts.ref);
  if (entries.length === 0) return null;

  const dir = join(opts.backupFolder, opts.kind);
  const zipPath = join(dir, `${stamp(opts.now ?? new Date())}.zip`);
  const tmpPath = `${zipPath}.tmp`;

  try {
    await mkdir(dir, { recursive: true });

    const files: Zippable = {};
    const list: string[] = [];
    let fileCount = 0;
    for (const entry of entries) {
      if (entry.status === 'D') {
        list.push(`${entry.path} (removido)`);
        continue;
      }
      const full = join(opts.root, entry.path);
      const info = await lstat(full).catch(() => null);
      if (!info) {
        list.push(`${entry.path} (removido)`);
        continue;
      }
      list.push(entry.path);
      if (info.isSymbolicLink() || !info.isFile()) continue; // link simbólico/submódulo: só listado
      const bytes = await readWithRetry(full, opts.retryDelayMs ?? 700);
      if (bytes === null) continue;
      files[entry.path] = normalizeText(bytes);
      fileCount++;
    }
    files['arquivos_diferentes.txt'] = new TextEncoder().encode(`${list.join('\n')}\n`);

    await writeFile(tmpPath, zipSync(files));
    await rename(tmpPath, zipPath);
    return { zipPath, fileCount };
  } catch (e) {
    await rm(tmpPath, { force: true });
    throw e;
  }
}

/** Apaga os backups mais antigos do tipo, mantendo os `keep` mais recentes. Devolve os apagados. */
export async function pruneBackups(backupFolder: string, kind: BackupKind, keep: number): Promise<string[]> {
  const dir = join(backupFolder, kind);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.zip')).sort();
  } catch {
    return [];
  }
  const doomed = names.slice(0, Math.max(0, names.length - keep));
  const deleted: string[] = [];
  for (const n of doomed) {
    const p = join(dir, n);
    await rm(p, { force: true });
    deleted.push(p);
  }
  return deleted;
}
