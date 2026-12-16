import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackup, defaultBackupFolder, normalizeText, pruneBackups } from '../../src/core/backup';
import { createRepo, type TmpRepo } from '../helpers/tmpRepo';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('normalizeText', () => {
  it('remove o BOM de UTF-8', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc('olá')]);
    expect(dec(normalizeText(withBom))).toBe('olá');
    expect(normalizeText(withBom)[0]).toBe(0x6f);
  });

  it('converte Windows-1252 para UTF-8', () => {
    const cp1252 = new Uint8Array([0x6f, 0x6c, 0xe1]); // "olá"
    expect(Array.from(normalizeText(cp1252))).toEqual(Array.from(enc('olá')));
  });

  it('não altera binário (byte nulo nos primeiros 8 KB)', () => {
    const bin = new Uint8Array([0x89, 0x50, 0x00, 0xe1, 0xff]);
    expect(Array.from(normalizeText(bin))).toEqual(Array.from(bin));
  });
});

describe('defaultBackupFolder', () => {
  it('fica no diretório do usuário', () => {
    expect(defaultBackupFolder()).toBe(join(homedir(), 'BranchFlow', 'backup'));
  });
});

describe('createBackup / pruneBackups', () => {
  let repo: TmpRepo;
  let backupDir: string;
  const now = new Date(2026, 11, 16, 14, 5, 9);

  beforeEach(async () => {
    repo = await createRepo();
    backupDir = await mkdtemp(join(tmpdir(), 'branchflow-bkp-'));
    await repo.commit('a.txt', 'um\n', 'a');
    await repo.commit('b.txt', 'dois\n', 'b');
    await repo.git('push', '-q', 'origin', 'main');
  });

  afterEach(async () => {
    await repo.cleanup();
    await rm(backupDir, { recursive: true, force: true });
  });

  const readZip = async (path: string) => unzipSync(new Uint8Array(await readFile(path)));

  it('gera o zip com a versão atual, lista os removidos e usa "/"', async () => {
    await repo.commit('a.txt', 'um alterado\n', 'altera a');
    await repo.commit('pasta/bom.txt', '\uFEFFolá\n', 'bom');
    await repo.git('rm', '-q', 'b.txt');
    await repo.git('commit', '-q', '-m', 'remove b');

    const result = await createBackup({ root: repo.work, kind: 'merge', ref: 'origin/main', backupFolder: backupDir, now });
    expect(result).not.toBeNull();
    expect(result!.zipPath).toBe(join(backupDir, 'merge', '2026_12_16_14_05_09.zip'));
    expect(result!.fileCount).toBe(2);

    const zip = await readZip(result!.zipPath);
    expect(dec(zip['a.txt'])).toBe('um alterado\n');
    expect(dec(zip['pasta/bom.txt'])).toBe('olá\n');
    expect(zip['pasta/bom.txt'][0]).toBe(0x6f); // sem BOM
    expect(zip['b.txt']).toBeUndefined();
    const list = dec(zip['arquivos_diferentes.txt']).split('\n').filter(Boolean);
    expect(list).toEqual(['a.txt', 'b.txt (removido)', 'pasta/bom.txt']);
    expect(Object.keys(zip).some((k) => k.includes('\\'))).toBe(false);
  });

  it('preserva nomes com acento e espaço', async () => {
    await repo.commit('ação 1.txt', 'conteúdo\n', 'novo');
    const result = await createBackup({ root: repo.work, kind: 'rebase', ref: 'origin/main', backupFolder: backupDir, now });
    const zip = await readZip(result!.zipPath);
    expect(dec(zip['ação 1.txt'])).toBe('conteúdo\n');
    expect(dec(zip['arquivos_diferentes.txt'])).toContain('ação 1.txt');
    expect(result!.zipPath).toContain(join('rebase', ''));
  });

  it('sem diferenças devolve null e não cria nada', async () => {
    const folder = join(backupDir, 'nao-criada');
    const result = await createBackup({ root: repo.work, kind: 'merge', ref: 'origin/main', backupFolder: folder, now });
    expect(result).toBeNull();
    await expect(stat(folder)).rejects.toThrow();
  });

  it('falha ao gravar não deixa zip nem arquivo temporário', async () => {
    await repo.commit('a.txt', 'novo\n', 'altera');
    await writeFile(join(backupDir, 'merge'), 'sou um arquivo, não uma pasta');
    await expect(
      createBackup({ root: repo.work, kind: 'merge', ref: 'origin/main', backupFolder: backupDir, now }),
    ).rejects.toThrow();
    expect((await readdir(backupDir)).filter((f) => f !== 'merge')).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('link simbólico no diff não derruba o backup', async () => {
    await symlink('a.txt', join(repo.work, 'atalho'));
    await repo.git('add', 'atalho');
    await repo.git('commit', '-q', '-m', 'link');
    const result = await createBackup({ root: repo.work, kind: 'merge', ref: 'origin/main', backupFolder: backupDir, now });
    const zip = await readZip(result!.zipPath);
    expect(dec(zip['arquivos_diferentes.txt'])).toContain('atalho');
  });

  it('pruneBackups mantém os N mais recentes só do tipo informado', async () => {
    const merge = join(backupDir, 'merge');
    const rebase = join(backupDir, 'rebase');
    await mkdir(merge, { recursive: true });
    await mkdir(rebase, { recursive: true });
    for (let i = 1; i <= 5; i++) await writeFile(join(merge, `2026_12_16_10_00_0${i}.zip`), 'x');
    for (let i = 1; i <= 2; i++) await writeFile(join(rebase, `2026_12_16_10_00_0${i}.zip`), 'x');

    const deleted = await pruneBackups(backupDir, 'merge', 3);
    expect(deleted.map((p) => p.split(/[\\/]/).pop())).toEqual(['2026_12_16_10_00_01.zip', '2026_12_16_10_00_02.zip']);
    expect((await readdir(merge)).sort()).toEqual([
      '2026_12_16_10_00_03.zip',
      '2026_12_16_10_00_04.zip',
      '2026_12_16_10_00_05.zip',
    ]);
    expect(await readdir(rebase)).toHaveLength(2);
  });

  it('pruneBackups com keep maior que o total não apaga nada', async () => {
    const merge = join(backupDir, 'merge');
    await mkdir(merge, { recursive: true });
    await writeFile(join(merge, '2026_12_16_10_00_01.zip'), 'x');
    expect(await pruneBackups(backupDir, 'merge', 3)).toEqual([]);
    expect(await pruneBackups(join(backupDir, 'inexistente'), 'merge', 3)).toEqual([]);
  });
});
