import { describe, expect, it } from 'vitest';
import type { PanelState } from '../../src/ext/protocol';
import { renderPanel } from '../../src/webview/render';

type Ready = Extract<PanelState, { screen: 'ready' }>;
const base: Ready = {
  screen: 'ready', operation: 'update', repo: '/r/x', branch: 'f', base: 'master_hotfix', remote: 'upstream',
  behind: 2, targets: ['develop'], target: 'develop', packageName: 'pacote_a', nameCheck: { ok: true },
  method: 'merge', strategy: 'none', files: [{ status: 'M', path: 'a.txt' }], backupFolder: '/b',
};
const states: PanelState[] = [
  { screen: 'loading' },
  { screen: 'no-git', output: 'x' },
  { screen: 'not-a-repo' },
  { screen: 'pick-repo', repos: [{ root: '/a', name: 'a', branch: 'm', clean: true, hasGit: true }] },
  { screen: 'dirty', files: ['a'] },
  base,
  { ...base, operation: 'package' },
  { ...base, files: [] },
  { screen: 'running', operation: 'update', steps: [{ id: 'fetch', status: 'active' }] },
  { screen: 'ask-push', branch: 'p', target: 'develop', remote: 'upstream' },
  { screen: 'success', operation: 'package', remote: 'upstream', result: { kind: 'success', branch: 'p', pushed: false } },
  { screen: 'conflict', conflictedFiles: ['a'] },
  { screen: 'error', message: 'a\nb' },
  { screen: 'error', message: 'x', operation: 'update' },
];

describe('correções da revisão final', () => {
  it('nenhuma tela usa style="" inline (a CSP do webview bloqueia)', () => {
    for (const s of states) expect(renderPanel(s), s.screen).not.toMatch(/\sstyle=/);
  });

  it('usa o remoto configurado, não "origin" fixo', () => {
    const upd = renderPanel(base);
    expect(upd).toContain('upstream/master_hotfix');
    expect(upd).not.toContain('origin/');
    const pack = renderPanel({ ...base, operation: 'package' });
    expect(pack).toContain('upstream/develop');
    expect(pack).not.toContain('origin/');
    const ask = renderPanel({ screen: 'ask-push', branch: 'p', target: 'develop', remote: 'upstream' });
    expect(ask).toContain('git push -u upstream p');
    expect(ask).not.toContain('origin');
    const ok = renderPanel({ screen: 'success', operation: 'package', remote: 'upstream', result: { kind: 'success', branch: 'p', pushed: false } });
    expect(ok).toContain('git push -u upstream p');
  });

  it('branch atrás da base sem arquivos próprios: botão habilitado; em dia: desabilitado', () => {
    const behind = renderPanel({ ...base, files: [], behind: 2 });
    expect(behind).not.toMatch(/data-act="run"[^>]*disabled/);
    expect(behind).toContain('Atualizar com merge');
    const upToDate = renderPanel({ ...base, files: [], behind: 0 });
    expect(upToDate).toMatch(/data-act="run"[^>]*disabled[^>]*>[^]*Já está atualizada/);
  });

  it('tela de carregando', () => {
    expect(renderPanel({ screen: 'loading' })).toContain('Verificando');
  });

  it('erro na aba Atualizar mantém as abas para ir ao pacote', () => {
    const h = renderPanel({ screen: 'error', message: 'x', operation: 'update' });
    expect(h).toContain('role="tablist"');
    expect(renderPanel({ screen: 'error', message: 'x' })).not.toContain('role="tablist"');
  });

  it('ask-push rotula o destino como "Destino"', () => {
    const h = renderPanel({ screen: 'ask-push', branch: 'p', target: 'develop', remote: 'origin' });
    expect(h).toContain('Destino');
    expect(h).not.toContain('<dt>Base</dt>');
  });
});
