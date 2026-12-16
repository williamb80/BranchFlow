import { defaultBackupFolder } from '../core/backup';
import type { Strategy } from '../core/strategy';
import type { CoreSettings } from '../core/types';

export type NormalizedSettings = CoreSettings & { defaultStrategy: 'ask' | Strategy };

const text = (v: unknown, fallback: string): string => (typeof v === 'string' && v.trim() !== '' ? v.trim() : fallback);

/** Converte valores crus das configurações em valores válidos (inválido → padrão). Sem dependência do VS Code. */
export function normalizeSettings(raw: Record<string, unknown>): NormalizedSettings {
  const keep = typeof raw.backupsToKeep === 'number' && Number.isFinite(raw.backupsToKeep) ? Math.max(1, Math.floor(raw.backupsToKeep)) : 3;
  const strategies = ['ask', 'none', 'base', 'mine'];
  const strategy = strategies.includes(raw.defaultMergeStrategy as string) ? (raw.defaultMergeStrategy as 'ask' | Strategy) : 'ask';
  return {
    baseBranch: text(raw.baseBranch, 'master_hotfix'),
    remote: text(raw.remote, 'origin'),
    backupFolder: text(raw.backupFolder, defaultBackupFolder()),
    backupsToKeep: keep,
    defaultStrategy: strategy,
  };
}

/** Valor da configuração `git.path` do VS Code (texto ou lista de candidatos) → caminho do git, ou undefined. */
export function normalizeGitPath(raw: unknown): string | undefined {
  const first = Array.isArray(raw) ? raw[0] : raw;
  return typeof first === 'string' && first.trim() !== '' ? first.trim() : undefined;
}
