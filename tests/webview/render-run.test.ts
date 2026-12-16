import { describe, expect, it } from 'vitest';
import type { PanelState } from '../../src/ext/protocol';
import { renderPanel } from '../../src/webview/render';

describe('telas de execução e resultado', () => {
  it('running: etapa ativa, aria-live, aviso de desfazer e cancelar', () => {
    const h = renderPanel({
      screen: 'running',
      operation: 'update',
      steps: [
        { id: 'fetch', status: 'done', detail: 'git fetch --prune origin' },
        { id: 'backup', status: 'active' },
        { id: 'apply', status: 'pending' },
      ],
    });
    expect(h).toContain('aria-live="polite"');
    expect(h.match(/aria-current="step"/g)).toHaveLength(1);
    expect(h).toContain('Gerando backup');
    expect(h.toLowerCase()).toContain('tudo é desfeito');
    expect(h).toContain('Cancelar e restaurar');
    expect(h).toContain('data-act="cancel"');
    expect(h).toContain('inert'); // o conteúdo fica inerte; só o rodapé com cancelar responde
  });

  it('running (push): etapa de envio', () => {
    const h = renderPanel({ screen: 'running', operation: 'package', steps: [{ id: 'push', status: 'active' }] });
    expect(h).toContain('Enviando');
  });

  it('ask-push: banner, comando e os dois botões', () => {
    const h = renderPanel({ screen: 'ask-push', branch: 'pacote_dev_2026', target: 'develop', remote: 'origin', backupPath: '/b/merge/x.zip' });
    expect(h).toContain('class="banner ok"');
    expect(h).toContain('git push -u origin');
    expect(h).toContain('pacote_dev_2026');
    expect(h).toContain('Enviar agora (push)');
    expect(h).toContain('Deixar local');
    expect(h).toContain('data-push="true"');
    expect(h).toContain('data-push="false"');
  });

  const backup = '/home/u/BranchFlow/backup/merge/2026_12_16_14_32_08.zip';

  it('success (atualizar): backup com copiar e mostrar, commits antes/depois', () => {
    const h = renderPanel({ screen: 'success', operation: 'update', result: { kind: 'success', backupPath: backup, before: 'a91c3e2', after: '7be04d9' } });
    expect(h).toContain('Branch atualizada');
    expect(h).toContain('Backup salvo');
    expect(h).toContain('data-act="copyPath"');
    expect(h).toContain('data-act="revealPath"');
    expect(h).toContain(`data-path="${backup}"`);
    expect(h).toContain('a91c3e2');
    expect(h).toContain('7be04d9');
    expect(h).toContain('data-act="dismiss"');
  });

  it('success (atualizar) sem backup não mostra o cartão de backup', () => {
    const h = renderPanel({ screen: 'success', operation: 'update', result: { kind: 'success' } });
    expect(h).not.toContain('Backup salvo');
  });

  it('success (pacote local): mostra o comando para enviar depois', () => {
    const h = renderPanel({ screen: 'success', operation: 'package', result: { kind: 'success', branch: 'pacote_dev', pushed: false, backupPath: backup } });
    expect(h).toContain('Pacote criado (local)');
    expect(h).toContain('git push -u origin pacote_dev');
    expect(h).toContain('Backup salvo');
  });

  it('success (pacote enviado)', () => {
    const h = renderPanel({ screen: 'success', operation: 'package', result: { kind: 'success', branch: 'pacote_dev', pushed: true } });
    expect(h).toContain('Pacote enviado');
    expect(h).not.toContain('Para enviar depois');
  });

  it('conflict: alerta, restaurado, arquivos com C, backup e voltar', () => {
    const h = renderPanel({ screen: 'conflict', conflictedFiles: ['src/a.ts', 'b.txt'], backupPath: backup });
    expect(h).toContain('role="alert"');
    expect(h.toLowerCase()).toContain('nada foi alterado');
    expect(h).toContain('class="checks"');
    expect(h).toContain('st-C');
    expect(h).toContain('b.txt');
    expect(h).toContain('Backup salvo');
    expect(h).toContain('Voltar e ajustar');
    expect(h).toContain('data-act="dismiss"');
  });

  it('error: mensagem escapada e botão do Output', () => {
    const h = renderPanel({ screen: 'error', message: 'falhou <script>alert(1)</script>' } as PanelState);
    expect(h).toContain('falhou');
    expect(h).not.toContain('<script>');
    expect(h).toContain('data-act="openOutput"');
    expect(h).toContain('data-act="dismiss"');
  });
});
