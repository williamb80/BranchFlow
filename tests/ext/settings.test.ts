import { homedir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeSettings } from '../../src/ext/settings';

describe('normalizeSettings', () => {
  it('usa os padrões do projeto quando não há configuração', () => {
    expect(normalizeSettings({})).toEqual({
      baseBranch: 'master_hotfix',
      remote: 'origin',
      backupFolder: join(homedir(), 'BranchFlow', 'backup'),
      backupsToKeep: 3,
      defaultStrategy: 'ask',
    });
  });

  it('backupsToKeep tem mínimo 1', () => {
    expect(normalizeSettings({ backupsToKeep: 0 }).backupsToKeep).toBe(1);
    expect(normalizeSettings({ backupsToKeep: -4 }).backupsToKeep).toBe(1);
    expect(normalizeSettings({ backupsToKeep: 5.7 }).backupsToKeep).toBe(5);
    expect(normalizeSettings({ backupsToKeep: 'abc' }).backupsToKeep).toBe(3);
  });

  it('estratégia inválida vira "ask"; válidas passam', () => {
    expect(normalizeSettings({ defaultMergeStrategy: 'foo' }).defaultStrategy).toBe('ask');
    for (const s of ['ask', 'none', 'base', 'mine']) {
      expect(normalizeSettings({ defaultMergeStrategy: s }).defaultStrategy).toBe(s);
    }
  });

  it('textos vazios ou em branco caem no padrão', () => {
    const s = normalizeSettings({ baseBranch: '  ', remote: '', backupFolder: '' });
    expect(s.baseBranch).toBe('master_hotfix');
    expect(s.remote).toBe('origin');
    expect(s.backupFolder).toBe(join(homedir(), 'BranchFlow', 'backup'));
  });
});
