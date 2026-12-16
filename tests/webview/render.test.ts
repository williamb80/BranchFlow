import { describe, expect, it } from 'vitest';
import type { PanelState } from '../../src/ext/protocol';
import { renderPanel } from '../../src/webview/render';

type Ready = Extract<PanelState, { screen: 'ready' }>;

const update: Ready = {
  screen: 'ready',
  operation: 'update',
  repo: '/home/u/loja-checkout',
  branch: 'feature/x',
  base: 'master_hotfix',
  remote: 'origin',
  behind: 1,
  targets: [],
  packageName: '',
  nameCheck: { ok: true },
  method: 'rebase',
  strategy: 'none',
  files: [
    { status: 'M', path: 'src/checkout/Cart Service.cs' },
    { status: 'A', path: 'çã/novo.txt' },
    { status: 'D', path: 'velho.txt' },
  ],
  backupFolder: '/home/u/BranchFlow/backup',
};

const pack: Ready = {
  ...update,
  operation: 'package',
  method: 'merge',
  targets: ['develop', 'main'],
  target: 'develop',
  packageName: 'pacote_develop_2026_12_16_10_00',
};

describe('telas de preparo', () => {
  it('no-git explica e oferece o download', () => {
    const h = renderPanel({ screen: 'no-git', output: 'git: command not found' });
    expect(h).toContain('Git não encontrado');
    expect(h).toContain('git: command not found');
    expect(h).toContain('data-act="openGitDownload"');
  });

  it('not-a-repo', () => {
    const h = renderPanel({ screen: 'not-a-repo' });
    expect(h).toContain('Esta pasta não é um repositório Git');
    expect(h).toContain('data-act="openFolder"');
  });

  it('pick-repo lista as pastas e desabilita as sem git', () => {
    const h = renderPanel({
      screen: 'pick-repo',
      repos: [
        { root: '/a', name: 'a', branch: 'main', clean: true, hasGit: true },
        { root: '/b', name: 'b', branch: null, clean: false, hasGit: false },
      ],
    });
    expect(h).toContain('Escolha o repositório');
    expect(h).toContain('value="/a"');
    expect(h).toMatch(/value="\/b"[^>]*disabled/);
    expect(h).toContain('Sem git');
  });

  it('dirty mostra os arquivos e deixa o formulário inerte', () => {
    const h = renderPanel({ screen: 'dirty', files: ['a.txt', 'dir/b.txt'] });
    expect(h).toContain('Há alterações não commitadas');
    expect(h).toContain('b.txt');
    expect(h).toContain('inert');
    expect(h).toContain('data-act="refresh"');
  });

  it('ready update (rebase): rótulos e flags invertidos', () => {
    const h = renderPanel(update);
    expect(h).toContain('role="tablist"');
    expect(h).toContain('Prevalece a base');
    expect(h).toContain('Prevalece a sua');
    expect(h).toContain('-X ours'); // base no rebase
    expect(h).toContain('-X theirs'); // sua no rebase
    expect(h).toContain('Atualizar com rebase');
    expect(h).toContain('Cart Service.cs');
    expect(h).toContain('origin/master_hotfix');
  });

  it('ready update (merge): base = -X theirs', () => {
    const h = renderPanel({ ...update, method: 'merge' });
    expect(h.indexOf('Prevalece a base')).toBeLessThan(h.indexOf('-X theirs'));
    expect(h).toContain('Atualizar com merge');
  });

  it('ready package: "Prevalece o destino" com -X ours', () => {
    const h = renderPanel(pack);
    expect(h).toContain('Prevalece o destino');
    expect(h).toContain('Prevalece a sua');
    expect(h).toContain('-X ours');
    expect(h).toContain('-X theirs');
    expect(h).toContain('pacote_develop_2026_12_16_10_00');
    expect(h).toContain('<option selected value="develop"');
    expect(h).toContain('Criar pacote');
  });

  it('nome inválido: aria-invalid, role=alert e botão primário desabilitado', () => {
    const h = renderPanel({ ...pack, packageName: 'a b', nameCheck: { ok: false, reason: 'spaces', message: 'O nome não pode conter espaços.' } });
    expect(h).toContain('aria-invalid="true"');
    expect(h).toContain('role="alert"');
    expect(h).toContain('O nome não pode conter espaços.');
    expect(h).toMatch(/data-act="run"[^>]*disabled/);
  });

  it('0 arquivos: "Já está atualizada" desabilitado e backup dispensado', () => {
    const h = renderPanel({ ...update, files: [], behind: 0 });
    expect(h).toContain('Backup dispensado');
    expect(h).toMatch(/data-act="run"[^>]*disabled[^>]*>[^]*Já está atualizada/);
  });

  it('escapa HTML em nomes de arquivo e branch', () => {
    const h = renderPanel({ ...update, branch: '<b>x</b>', files: [{ status: 'M', path: 'a/<img src=x>.txt' }] });
    expect(h).not.toContain('<img src=x>');
    expect(h).not.toContain('<b>x</b>');
  });

  it('mais de 5 arquivos: botão de expandir; expandido mostra todos', () => {
    const files = Array.from({ length: 8 }, (_, i) => ({ status: 'M' as const, path: `f${i}.txt` }));
    const closed = renderPanel({ ...update, files });
    expect(closed).toContain('Mostrar todos (8)');
    expect(closed).not.toContain('f7.txt');
    const open = renderPanel({ ...update, files }, { filesOpen: true });
    expect(open).toContain('f7.txt');
    expect(open).toContain('Mostrar menos');
  });
});
