import type { DiffEntry } from '../core/repo';
import type { Strategy } from '../core/strategy';
import type { Operation, PanelState } from '../ext/protocol';

export interface UiState {
  filesOpen?: boolean;
}

type Ready = Extract<PanelState, { screen: 'ready' }>;

const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const ic = (name: string): string => `<i class="codicon codicon-${name}" aria-hidden="true"></i>`;

const STATUS: Record<string, string> = {
  M: 'Modificado',
  A: 'Adicionado',
  D: 'Removido',
  T: 'Tipo alterado',
  U: 'Não rastreado',
  C: 'Em conflito',
};

const PREVIEW_COUNT = 5;

/** Flag real do git para a escolha, conforme o tipo de operação (espelha o spec). */
export function strategyFlag(s: Ready, choice: Strategy): string | null {
  if (choice === 'none') return null;
  if (s.operation === 'package') return choice === 'base' ? '-X ours' : '-X theirs';
  const merge = s.method === 'merge';
  if (choice === 'base') return merge ? '-X theirs' : '-X ours';
  return merge ? '-X ours' : '-X theirs';
}

const baseName = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

// ---------- blocos ----------

const wrap = (scroll: string, footer = ''): string =>
  `<div class="panel" aria-label="BranchFlow"><div class="body"><div class="scroll">${scroll}</div>${footer}</div></div>`;

const foot = (buttons: string, cap?: string): string =>
  `<div class="foot">${buttons}${cap ? `<p class="cap">${cap}</p>` : ''}</div>`;

const primary = (act: string, icon: string, label: string, disabled = false): string =>
  `<button class="btn primary" data-act="${act}" data-fid="primary"${disabled ? ' disabled' : ''}>${ic(icon)}${label}</button>`;

const secondary = (act: string, icon: string, label: string): string =>
  `<button class="btn secondary" data-act="${act}">${ic(icon)}${label}</button>`;

function fileRow(status: string, path: string): string {
  const i = path.lastIndexOf('/');
  const dir = i >= 0 ? path.slice(0, i) : '';
  const name = path.slice(i + 1);
  const label = STATUS[status] ?? status;
  return `<li class="file${status === 'D' ? ' del' : ''}" title="${esc(path)} — ${label}"><span class="st st-${esc(status)}" role="img" aria-label="${label}">${esc(status)}</span><span class="fname"><b>${esc(name)}</b>${dir ? `<span class="dir"><bdi>${esc(dir)}</bdi></span>` : ''}</span></li>`;
}

function context(s: Ready): string {
  const right = s.operation === 'update' ? `${s.remote}/${s.base}` : `${s.remote}/${s.target ?? ''}`;
  return `<section class="ctx" aria-label="Repositório">
    <div class="repo"><span class="tile">${ic('repo')}</span><div class="t"><b>${esc(baseName(s.repo))}</b><span class="p" title="${esc(s.repo)}">${esc(s.repo)}</span></div><span class="pill ok">${ic('check')}Árvore limpa</span></div>
    <div class="flow" aria-label="Fluxo"><span class="fl">Sua branch</span><span class="ref" title="${esc(s.branch)}">${ic('git-branch')}<span>${esc(s.branch)}</span></span><span class="fl">${s.operation === 'update' ? 'Base' : 'Destino'}</span><span class="ref" title="${esc(right)}">${ic('git-branch')}<span>${esc(right)}</span></span></div>
  </section>`;
}

function tabs(s: Pick<Ready, 'operation'>, disabled = false): string {
  const tab = (id: string, op: string, icon: string, label: string): string =>
    `<button class="tab" role="tab" id="tab-${id}" data-act="tab" data-v="${op}" data-fid="tab-${id}" aria-selected="${s.operation === op}" tabindex="${s.operation === op ? 0 : -1}"${disabled ? ' disabled' : ''}>${ic(icon)}${label}</button>`;
  return `<div class="tabs" role="tablist" aria-label="Operação">${tab('update', 'update', 'git-merge', 'Atualizar')}${tab('package', 'package', 'package', 'Enviar pacote')}</div>`;
}

function methodSection(s: Ready): string {
  const rebase = s.method === 'rebase';
  const target = `${s.remote}/${s.base}`;
  const opt = (value: string, icon: string, title: string, sub: string): string =>
    `<label class="opt"><input type="radio" name="method" value="${value}" data-act="method" data-fid="m-${value}"${s.method === value ? ' checked' : ''}><span class="chk">${ic('check')}</span><span class="ot">${ic(icon)}${title}</span><span class="os">${sub}</span></label>`;
  const note = rebase
    ? `<p><b>Rebase</b> reaplica seus commits sobre <code>${esc(target)}</code>. O histórico fica linear e os commits ganham novos hashes.</p><p class="warnline">${ic('warning')}<span>Evite em branch já publicada: os hashes mudam.</span></p>`
    : `<p><b>Merge</b> cria um commit de merge e preserva seus commits e hashes originais.</p><p>Mais seguro em branches compartilhadas.</p>`;
  return `<section class="sec" aria-labelledby="h-met"><div class="h"><h3 id="h-met">Método</h3></div>
    <div class="opts" role="radiogroup" aria-labelledby="h-met">${opt('rebase', 'git-pull-request', 'Rebase', 'Histórico linear')}${opt('merge', 'git-merge', 'Merge', 'Preserva commits')}</div>
    <div class="note${rebase ? ' warn' : ''}" role="status">${ic('info')}<div>${note}</div></div></section>`;
}

function strategySection(s: Ready): string {
  const pack = s.operation === 'package';
  const baseLabel = pack ? 'Prevalece o destino' : 'Prevalece a base';
  const baseSub = pack ? `Em conflito, vale ${s.target ?? 'o destino'}` : `Em conflito, vale ${s.base}`;
  const rows: [Strategy, string, string][] = [
    ['none', 'Nenhuma', 'Conflito cancela a operação'],
    ['base', baseLabel, baseSub],
    ['mine', 'Prevalece a sua', 'Em conflito, vale sua branch'],
  ];
  const html = rows
    .map(([v, t, sub]) => {
      const flag = strategyFlag(s, v);
      return `<label class="row"><input type="radio" name="strat" value="${v}" data-act="strat" data-fid="s-${v}"${s.strategy === v ? ' checked' : ''}><span class="dot"></span><span class="rt"><b>${t}</b><small>${esc(sub)}</small></span>${flag ? `<span class="flag">${flag}</span>` : ''}</label>`;
    })
    .join('');
  const help =
    s.operation === 'update' && s.method === 'rebase'
      ? `<p class="help">${ic('info')} No rebase os papéis do Git se invertem; o BranchFlow já ajusta a flag para você.</p>`
      : '';
  return `<section class="sec" aria-labelledby="h-str"><div class="h"><h3 id="h-str">Em caso de conflito</h3></div><div class="rows" role="radiogroup" aria-labelledby="h-str">${html}</div>${help}</section>`;
}

function filesSection(s: Ready, ui: UiState): string {
  const n = s.files.length;
  const range = s.operation === 'update' ? `${s.remote}/${s.base}...HEAD` : `${s.remote}/${s.target ?? ''}...HEAD`;
  if (n === 0) {
    const msg = s.operation === 'update' ? (s.behind > 0 ? 'Você não tem arquivos diferentes da base; a atualização só traz as novidades dela.' : `Sua branch já contém tudo de <code>${esc(s.remote)}/${esc(s.base)}</code>.`) : 'Nada a enviar.';
    return `<section class="sec"><div class="h"><h3>Arquivos diferentes</h3><span class="count">0</span></div><div class="files"><div class="empty"><span class="tile">${ic('check')}</span><b>Nenhuma diferença</b><p>${msg}</p></div></div></section>`;
  }
  const shown: DiffEntry[] = ui.filesOpen ? s.files : s.files.slice(0, PREVIEW_COUNT);
  const more =
    n > PREVIEW_COUNT
      ? `<button class="more" data-act="files" data-fid="more" aria-expanded="${!!ui.filesOpen}">${ui.filesOpen ? 'Mostrar menos' : `Mostrar todos (${n})`}${ic('chevron-down')}</button>`
      : '';
  return `<section class="sec" aria-labelledby="h-fil"><div class="h"><h3 id="h-fil">Arquivos diferentes</h3><span class="count" aria-label="${n} arquivos">${n}</span></div>
    <div class="files"><ul>${shown.map((f) => fileRow(f.status, f.path)).join('')}</ul>${more}</div><p class="help"><code>${esc(range)}</code></p></section>`;
}

function backupSection(s: Ready): string {
  if (s.files.length === 0) {
    return `<div class="backup off"><span class="tile">${ic('archive')}</span><div class="bt"><b>Backup dispensado</b><span>Sem diferenças, não há o que salvar.</span></div></div>`;
  }
  const kind = s.operation === 'update' ? s.method : 'merge';
  const dir = `${s.backupFolder}/${kind}/`;
  return `<div class="backup"><span class="tile">${ic('archive')}</span><div class="bt"><b>Backup antes de alterar</b><span title="${esc(dir)}">${esc(dir)}</span></div><button class="ibtn" data-act="openSettings" title="Alterar pasta de backup" aria-label="Alterar pasta de backup">${ic('folder-opened')}</button></div>`;
}

function nameField(s: Ready): string {
  const ok = s.nameCheck.ok;
  const reason = s.nameCheck.ok ? '' : s.nameCheck.message;
  return `<div class="field ${ok ? 'good' : 'bad'}" id="nf"><label for="nm">Branch intermediária <small>editável</small></label>
    <div class="inp"><input id="nm" data-fid="nm" value="${esc(s.packageName)}" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="nm-msg" aria-invalid="${!ok}"><span class="end"><button class="ibtn" data-act="resetName" title="Restaurar nome padrão" aria-label="Restaurar nome padrão">${ic('discard')}</button></span></div>
    <div class="msg" id="nm-msg" role="${ok ? 'status' : 'alert'}">${ok ? `${ic('check')}<span>Nome válido e disponível.</span>` : `${ic('error')}<span>${esc(reason)}</span>`}</div></div>`;
}

function targetField(s: Ready): string {
  const target = s.target ?? '';
  const options = s.targets
    .map((b) => `<option${b === target ? ' selected' : ''} value="${esc(b)}">${esc(s.remote)}/${esc(b)}</option>`)
    .join('');
  return `<div class="field"><label for="dest">Ambiente de destino <small>${s.targets.length} branches remotas</small></label>
    <div class="sel"><span class="l">${ic('git-branch')}</span><select id="dest" data-act="dest" data-fid="dest">${options}</select><span class="r">${ic('chevron-down')}</span></div>
    <p class="help">O pacote nasce de <code>${esc(s.remote)}/${esc(target)}</code> e recebe o merge de <code>${esc(s.branch)}</code>.</p></div>`;
}

// ---------- telas ----------

function renderReady(s: Ready, ui: UiState): string {
  const empty = s.files.length === 0;
  if (s.operation === 'update') {
    const upToDate = s.behind === 0; // sem commits novos na base: nada a aplicar (mesmo com arquivos seus diferentes)
    const label = upToDate ? 'Já está atualizada' : `Atualizar com ${s.method}`;
    return wrap(
      `${context(s)}${tabs(s)}<div role="tabpanel" aria-labelledby="tab-update" class="contents">${methodSection(s)}${strategySection(s)}${filesSection(s, ui)}${backupSection(s)}</div>`,
      foot(primary('run', s.method === 'rebase' ? 'git-pull-request' : 'git-merge', label, upToDate), `${ic('lock')}<span>${upToDate ? 'Sua branch já tem tudo da base.' : 'Backup antes de alterar. Conflito desfaz tudo.'}</span>`),
    );
  }
  const blocked = !s.nameCheck.ok || empty;
  return wrap(
    `${context(s)}${tabs(s)}<div role="tabpanel" aria-labelledby="tab-package" class="contents">${targetField(s)}${nameField(s)}${strategySection(s)}${filesSection(s, ui)}${backupSection(s)}</div>`,
    foot(primary('run', 'package', empty ? 'Sem diferenças' : 'Criar pacote', blocked), `${ic('info')}<span>Você decide sobre o push só no final.</span>`),
  );
}

function renderDirty(files: string[]): string {
  const rows = files
    .map((p) => fileRow('M', p).replace(/<span class="st st-M"[^>]*>M<\/span>/, '<span class="st st-U" role="img" aria-label="Alterado">•</span>'))
    .join('');
  const banner = `<div class="banner warn" role="alert">${ic('warning')}<div class="bx"><b>Há alterações não commitadas</b><p>Faça commit, stash ou descarte antes de continuar. O BranchFlow não mexe no que ainda não foi commitado.</p></div></div>`;
  const list = `<section class="sec"><div class="h"><h3>Pendentes</h3><span class="count">${files.length}</span></div><div class="files"><ul>${rows}</ul></div></section>`;
  const inert = `<div class="inert-dim col" inert aria-hidden="true">${tabs({ operation: 'update' }, true)}</div>`;
  return wrap(`${banner}${list}${inert}`, foot(`<div class="btns">${primary('refresh', 'refresh', 'Verificar novamente')}${secondary('openScm', 'source-control', 'Abrir Controle do Código-Fonte')}</div>`));
}

function renderPick(s: Extract<PanelState, { screen: 'pick-repo' }>): string {
  const items = s.repos
    .map((r) => {
      const tone = !r.hasGit ? 'err' : r.clean ? 'ok' : 'warn';
      const label = !r.hasGit ? 'Sem git' : r.clean ? 'Limpo' : 'Com alterações';
      const tIcon = tone === 'ok' ? 'check' : tone === 'warn' ? 'warning' : 'error';
      return `<label class="repo-opt"><input type="radio" name="repo" value="${esc(r.root)}" data-act="repo" data-fid="r-${esc(r.root)}"${r.hasGit ? '' : ' disabled'}><span class="tile">${ic(r.hasGit ? 'repo' : 'folder')}</span><span class="t"><b>${esc(r.name)}</b><span class="pth" title="${esc(r.root)}">${esc(r.root)}</span><span class="meta">${r.branch ? `<span class="ref">${ic('git-branch')}<span>${esc(r.branch)}</span></span>` : ''}<span class="pill ${tone}">${ic(tIcon)}${label}</span></span></span></label>`;
    })
    .join('');
  return wrap(
    `<div class="hero tight"><div class="badge info">${ic('repo')}</div><h3>Escolha o repositório</h3><p>Seu workspace tem ${s.repos.length} pastas. O BranchFlow trabalha em uma por vez.</p></div><div class="repos" role="radiogroup" aria-label="Repositório">${items}</div>`,
    foot(primary('pickRepo', 'arrow-right', 'Continuar', true), `${ic('info')}<span>Escolha um repositório com git para continuar.</span>`),
  );
}

function renderLoading(): string {
  return wrap(`<div class="hero"><div class="badge info">${ic('loading')}</div><h3>Verificando o repositório…</h3><p>Buscando o estado do git. Nada será alterado.</p></div>`);
}

function renderNoGit(output: string): string {
  return wrap(
    `<div class="hero"><div class="badge err">${ic('terminal')}</div><h3>Git não encontrado</h3><p>O BranchFlow usa o <code>git</code> instalado na máquina e não instala nada sozinho.</p></div>
     <div class="terminal" role="img" aria-label="Saída do terminal"><span class="pr">$</span> git --version<br><span class="er">${esc(output)}</span></div>
     <section class="sec"><div class="h"><h3>Como resolver</h3></div><ol class="checks num"><li>Instale o Git e reinicie o VS Code.</li><li>Ou informe o caminho em <code>git.path</code>.</li></ol></section>`,
    foot(`<div class="btns">${primary('openGitDownload', 'link-external', 'Baixar o Git')}<div class="btns h">${secondary('openSettings', 'settings-gear', 'git.path')}${secondary('refresh', 'refresh', 'Verificar')}</div></div>`),
  );
}

function renderNotARepo(): string {
  return wrap(
    `<div class="hero"><div class="badge warn">${ic('git-branch')}</div><h3>Esta pasta não é um repositório Git</h3><p>O BranchFlow só funciona dentro de um repositório. Nada foi alterado.</p></div>
     <div class="note">${ic('info')}<div><p>Abra a pasta raiz de um projeto versionado, ou clone um repositório existente.</p></div></div>`,
    foot(`<div class="btns">${primary('openFolder', 'folder-opened', 'Abrir outra pasta…')}${secondary('refresh', 'refresh', 'Verificar novamente')}</div>`),
  );
}

const STEP_LABEL: Record<string, string> = {
  fetch: 'Buscando atualizações',
  backup: 'Gerando backup',
  apply: 'Aplicando a operação',
  push: 'Enviando para o remoto',
};
const STEP_ICON: Record<string, string> = { fetch: 'cloud-download', backup: 'archive', apply: 'git-merge', push: 'cloud-upload' };

function renderRunning(s: Extract<PanelState, { screen: 'running' }>): string {
  const total = s.steps.length;
  const current = Math.max(1, s.steps.filter((x) => x.status === 'done').length + 1);
  const items = s.steps
    .map((st) => {
      const glyph = st.status === 'done' ? ic('check') : st.status === 'active' ? ic('loading') : st.status === 'fail' ? ic('error') : ic(STEP_ICON[st.id] ?? 'circle-small');
      return `<li class="step ${st.status}"${st.status === 'active' ? ' aria-current="step"' : ''}><span class="sicon">${glyph}</span><div class="stx"><b>${STEP_LABEL[st.id] ?? st.id}</b>${st.detail ? `<span>${esc(st.detail)}</span>` : '<span></span>'}</div></li>`;
    })
    .join('');
  const title = s.operation === 'update' ? 'Atualizando a branch' : 'Preparando o pacote';
  const body = `<section class="card" aria-live="polite"><div class="ct"><b>${title}</b><span class="pill">${Math.min(current, total)} de ${total}</span></div><ol class="steps" aria-label="Etapas">${items}</ol></section>
    <div class="note">${ic('shield')}<div><p>Se algo falhar, tudo é desfeito automaticamente.</p><p>Você pode cancelar a qualquer momento.</p></div></div>`;
  return wrap(`<div inert class="contents">${body}</div>`, foot(`<button class="btn secondary" data-act="cancel" data-fid="cancel">${ic('discard')}Cancelar e restaurar</button>`));
}

function backupCard(path?: string): string {
  if (!path) return '';
  return `<div class="backup"><span class="tile">${ic('archive')}</span><div class="bt"><b>Backup salvo</b><span title="${esc(path)}">${esc(path)}</span></div>
    <button class="ibtn" data-act="copyPath" data-path="${esc(path)}" title="Copiar caminho" aria-label="Copiar caminho do backup">${ic('copy')}</button><button class="ibtn" data-act="revealPath" data-path="${esc(path)}" title="Mostrar na pasta" aria-label="Mostrar backup na pasta">${ic('folder-opened')}</button></div>`;
}

function renderAskPush(s: Extract<PanelState, { screen: 'ask-push' }>): string {
  const body = `<div class="banner ok" role="status">${ic('check')}<div class="bx"><b>Merge concluído sem conflitos</b><p>A branch <code>${esc(s.branch)}</code> foi criada localmente. Nada foi enviado ainda.</p></div></div>
    <section class="card"><div class="ct"><b>Enviar agora?</b></div><dl class="kv"><dt>Comando</dt><dd class="mono">git push -u ${esc(s.remote)} ${esc(s.branch)}</dd><dt>Branch</dt><dd class="mono" title="${esc(s.branch)}">${esc(s.branch)}</dd><dt>Destino</dt><dd class="mono">${esc(s.remote)}/${esc(s.target)}</dd></dl>
    <p class="help mt">Se preferir, deixe local e envie depois pelo Controle do Código-Fonte.</p></section>${backupCard(s.backupPath)}`;
  return wrap(
    body,
    foot(
      `<div class="btns"><button class="btn primary" data-act="answerPush" data-push="true" data-fid="primary">${ic('cloud-upload')}Enviar agora (push)</button><button class="btn secondary" data-act="answerPush" data-push="false">Deixar local</button></div>`,
      `${ic('lock')}<span>Você volta para a sua branch ao final.</span>`,
    ),
  );
}

function renderSuccess(s: Extract<PanelState, { screen: 'success' }>): string {
  const r = s.result;
  let hero: string;
  let card: string;
  let cap: string;
  if (s.operation === 'update') {
    hero = `<div class="hero"><div class="badge ok">${ic('check')}</div><h3>Branch atualizada</h3><p>Sua branch agora contém tudo da base.</p></div>`;
    card = r.before || r.after ? `<section class="card"><dl class="kv"><dt>Antes</dt><dd class="mono">${esc(r.before ?? '—')}</dd><dt>Depois</dt><dd class="mono">${esc(r.after ?? '—')}</dd></dl></section>` : '';
    cap = `${ic('info')}<span>Nada foi enviado ao remoto.</span>`;
  } else {
    const branch = r.branch ?? '';
    const pushed = r.pushed === true;
    hero = `<div class="hero"><div class="badge ok">${ic(pushed ? 'cloud-upload' : 'package')}</div><h3>${pushed ? 'Pacote enviado' : 'Pacote criado (local)'}</h3><p>${pushed ? `<code>${esc(branch)}</code> está no remoto.` : `<code>${esc(branch)}</code> ficou só na sua máquina.`}</p></div>`;
    card = `<section class="card"><dl class="kv"><dt>Branch</dt><dd class="mono" title="${esc(branch)}">${esc(branch)}</dd><dt>Push</dt><dd>${pushed ? 'Enviado' : 'Não enviado'}</dd></dl>${pushed ? '' : `<p class="help mt">Para enviar depois: <code>git push -u ${esc(s.remote ?? 'origin')} ${esc(branch)}</code></p>`}</section>`;
    cap = `${ic('info')}<span>Você está de volta na sua branch.</span>`;
  }
  return wrap(`${hero}${card}${backupCard(r.backupPath)}`, foot(`<button class="btn primary" data-act="dismiss" data-fid="primary">Concluir</button>`, cap));
}

function renderConflict(s: Extract<PanelState, { screen: 'conflict' }>): string {
  const rows = s.conflictedFiles.map((p) => fileRow('C', p)).join('');
  const body = `<div class="banner err" role="alert">${ic('error')}<div class="bx"><b>Conflito encontrado</b><p>Nada foi alterado: o estado original foi restaurado.</p></div></div>
    <section class="card"><div class="ct"><b>O que foi desfeito</b></div><ul class="checks">
      <li>${ic('check')}<span>Operação interrompida<small>rebase/merge abortado</small></span></li>
      <li>${ic('check')}<span>Sua branch voltou ao commit de antes<small>nenhum arquivo ficou pela metade</small></span></li>
      <li>${ic('check')}<span>Nenhuma branch temporária ficou para trás</span></li></ul></section>
    <section class="sec"><div class="h"><h3>Arquivos em conflito</h3><span class="count">${s.conflictedFiles.length}</span></div><div class="files"><ul>${rows}</ul></div><p class="help">Tente outra estratégia ou resolva manualmente na sua branch e repita.</p></section>${backupCard(s.backupPath)}`;
  return wrap(body, foot(`<div class="btns">${primary('dismiss', 'refresh', 'Voltar e ajustar')}${secondary('openOutput', 'output', 'Ver detalhes no Output')}</div>`));
}

function renderError(message: string, operation?: Operation): string {
  const body = `<div class="banner err" role="alert">${ic('error')}<div class="bx"><b>Não foi possível concluir</b><p class="pre">${esc(message)}</p></div></div>
    <div class="note">${ic('shield')}<div><p>Seu repositório não foi deixado pela metade.</p></div></div>`;
  const tabBar = operation ? tabs({ operation }) : '';
  return wrap(`${tabBar}${body}`, foot(`<div class="btns">${primary('dismiss', 'refresh', 'Voltar')}${secondary('openOutput', 'output', 'Abrir o Output')}</div>`));
}

export function renderPanel(state: PanelState, ui: UiState = {}): string {
  switch (state.screen) {
    case 'no-git':
      return renderNoGit(state.output);
    case 'not-a-repo':
      return renderNotARepo();
    case 'pick-repo':
      return renderPick(state);
    case 'dirty':
      return renderDirty(state.files);
    case 'ready':
      return renderReady(state, ui);
    case 'running':
      return renderRunning(state);
    case 'ask-push':
      return renderAskPush(state);
    case 'success':
      return renderSuccess(state);
    case 'conflict':
      return renderConflict(state);
    case 'error':
      return renderError(state.message, state.operation);
    case 'loading':
      return renderLoading();
  }
}
