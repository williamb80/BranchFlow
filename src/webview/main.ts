import type { PanelState, ToHost, ToWebview } from '../ext/protocol';
import { renderPanel, type UiState } from './render';

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void };

const vscode = acquireVsCodeApi();
const root = document.getElementById('root') as HTMLElement;
const ui: UiState = {};
let state: PanelState | undefined;
let pickedRepo: string | undefined;

const post = (m: ToHost): void => vscode.postMessage(m);

function paint(): void {
  if (!state) return;
  const active = document.activeElement as HTMLElement | null;
  const fid = active?.dataset?.fid;
  const typingName = active?.id === 'nm';
  const oldInput = typingName ? (active as HTMLInputElement) : null;

  root.innerHTML = renderPanel(state, ui);

  // O campo de nome não é recriado a cada tecla: preserva cursor e seleção.
  const fresh = root.querySelector<HTMLInputElement>('#nm');
  if (oldInput && fresh) {
    const ariaInvalid = fresh.getAttribute('aria-invalid') ?? 'false';
    fresh.replaceWith(oldInput);
    oldInput.setAttribute('aria-invalid', ariaInvalid);
    oldInput.focus();
  } else if (fid) {
    const el = root.querySelector<HTMLElement>(`[data-fid="${CSS.escape(fid)}"]`);
    if (el && !(el as HTMLButtonElement).disabled) el.focus();
  }

  if (state.screen === 'pick-repo' && pickedRepo) {
    const input = root.querySelector<HTMLInputElement>(`input[name="repo"][value="${CSS.escape(pickedRepo)}"]`);
    if (input) input.checked = true;
    const btn = root.querySelector<HTMLButtonElement>('[data-act="pickRepo"]');
    if (btn && input) btn.disabled = false;
  }
}

window.addEventListener('message', (e: MessageEvent<ToWebview>) => {
  if (e.data?.type !== 'state') return;
  if (state?.screen !== e.data.state.screen) ui.filesOpen = false;
  state = e.data.state;
  paint();
});

document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el || el.matches('input,select') || (el as HTMLButtonElement).disabled) return;
  switch (el.dataset.act) {
    case 'tab':
      post({ type: 'switchOperation', operation: el.dataset.v === 'package' ? 'package' : 'update' });
      break;
    case 'files':
      ui.filesOpen = !ui.filesOpen;
      paint();
      break;
    case 'resetName':
      if (state?.screen === 'ready' && state.target) post({ type: 'setTarget', target: state.target });
      break;
    case 'pickRepo':
      if (pickedRepo) post({ type: 'selectRepo', root: pickedRepo });
      break;
    case 'answerPush':
      post({ type: 'answerPush', push: el.dataset.push === 'true' });
      break;
    case 'copyPath':
    case 'revealPath':
      if (el.dataset.path) post({ type: el.dataset.act, path: el.dataset.path });
      break;
    case 'run':
    case 'refresh':
    case 'cancel':
    case 'dismiss':
    case 'openOutput':
    case 'openSettings':
    case 'openScm':
    case 'openFolder':
    case 'openGitDownload':
      post({ type: el.dataset.act });
      break;
  }
});

document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement | HTMLSelectElement;
  switch (t.dataset?.act) {
    case 'method':
      post({ type: 'setMethod', method: t.value === 'rebase' ? 'rebase' : 'merge' });
      break;
    case 'strat':
      post({ type: 'setStrategy', strategy: t.value as 'none' | 'base' | 'mine' });
      break;
    case 'dest':
      post({ type: 'setTarget', target: t.value });
      break;
    case 'repo':
      pickedRepo = t.value;
      paint();
      break;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'nm') post({ type: 'setName', name: t.value });
});

document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (!t.matches?.('.tab') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  post({ type: 'switchOperation', operation: t.dataset.v === 'update' ? 'package' : 'update' });
});

post({ type: 'ready' });
