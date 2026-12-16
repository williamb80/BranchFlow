import { defaultPackageName, validateBranchName, type NameCheck } from '../core/branchName';
import { gitVersion } from '../core/git';
import {
  dirtyFiles,
  diffFiles,
  fetchPrune,
  remoteBranches,
  resolveRepo,
  type RepoInfo,
} from '../core/repo';
import { pushPackage, sendPackage } from '../core/sendPackage';
import type { Strategy } from '../core/strategy';
import type { BlockedResult, OperationResult, Reporter, RunContext } from '../core/types';
import { previewUpdate, updateLocal } from '../core/updateLocal';
import type { Method, Operation, PanelState, RepoChoice, StepView, ToHost } from './protocol';
import type { NormalizedSettings } from './settings';

export interface ControllerDeps {
  folders(): { path: string; name: string }[];
  settings(): NormalizedSettings;
  log(line: string): void;
  now?: () => Date;
}

type Listener = (s: PanelState) => void;
type ReadyState = Extract<PanelState, { screen: 'ready' }>;

const STICKY = new Set<PanelState['screen']>(['ask-push', 'success', 'conflict', 'error']);
const REFRESH_TIMEOUT_MS = 30_000;

/** Coordena núcleo e painel: monta o estado, executa uma operação por vez e traduz resultados em telas. */
export class BranchFlowController {
  private state: PanelState = { screen: 'loading' };
  private refreshAbort?: AbortController;
  private nameSeq = 0;
  private listeners = new Set<Listener>();
  private running = false;
  private abort?: AbortController;
  private refreshSeq = 0;
  private selectedRoot?: string;
  private operation: Operation = 'update';
  private method: Method = 'merge';
  private strategy?: Strategy;
  private target?: string;
  private name = '';
  private nameTouched = false;

  constructor(private deps: ControllerDeps) {}

  getState(): PanelState {
    return this.state;
  }

  onState(cb: Listener): { dispose(): void } {
    this.listeners.add(cb);
    return { dispose: () => void this.listeners.delete(cb) };
  }

  private set(state: PanelState): void {
    this.state = state;
    for (const l of this.listeners) l(state);
  }

  async handle(msg: ToHost): Promise<void> {
    switch (msg.type) {
      case 'ready':
        return this.refresh({ auto: true });
      case 'refresh':
        return this.refresh({ auto: msg.auto });
      case 'dismiss':
        return this.refresh();
      case 'selectRepo':
        this.selectedRoot = msg.root;
        return this.refresh();
      case 'switchOperation':
        this.operation = msg.operation;
        return this.refresh();
      case 'setMethod':
        this.method = msg.method;
        return this.patchReady({ method: msg.method });
      case 'setStrategy':
        this.strategy = msg.strategy;
        return this.patchReady({ strategy: msg.strategy });
      case 'setTarget':
        this.target = msg.target;
        this.nameTouched = false;
        return this.refresh();
      case 'setName':
        return this.setName(msg.name);
      case 'run':
        return this.run();
      case 'cancel':
        this.abort?.abort();
        return;
      case 'answerPush':
        return this.answerPush(msg.push);
      default:
        return; // openOutput, openSettings, copyPath, revealPath: tratados pela camada do VS Code
    }
  }

  // ---------- estado ----------

  async refresh(opts: { auto?: boolean } = {}): Promise<void> {
    if (this.running) return;
    // Atualização automática (painel reaberto) não apaga uma tela de resultado que o usuário ainda não viu.
    if (opts.auto && STICKY.has(this.state.screen)) {
      this.set(this.state);
      return;
    }
    const seq = ++this.refreshSeq;
    this.refreshAbort?.abort();
    const ac = new AbortController();
    this.refreshAbort = ac;
    const timer = setTimeout(() => ac.abort(), REFRESH_TIMEOUT_MS);
    let next: PanelState;
    try {
      next = await this.buildState(ac.signal);
    } catch (e) {
      const message = ac.signal.aborted
        ? 'O remoto não respondeu a tempo (verifique a rede e as credenciais do git). Nada foi alterado.'
        : (e as Error).message;
      next = { screen: 'error', message, operation: this.operation };
    } finally {
      clearTimeout(timer);
    }
    if (seq !== this.refreshSeq || this.running) return;
    this.set(next);
  }

  private fromBlocked(b: BlockedResult): PanelState {
    return b.reason === 'dirty-tree'
      ? { screen: 'dirty', files: b.files ?? [] }
      : { screen: 'error', message: b.message, operation: this.operation };
  }

  private coreSettings(s: NormalizedSettings) {
    const { baseBranch, remote, backupFolder, backupsToKeep } = s;
    return { baseBranch, remote, backupFolder, backupsToKeep };
  }

  private ctx(root: string, reporter: Reporter, signal?: AbortSignal): RunContext {
    return { root, settings: this.coreSettings(this.deps.settings()), reporter, signal, now: this.deps.now };
  }

  private async buildState(signal: AbortSignal): Promise<PanelState> {
    const version = await gitVersion();
    if (version === null) {
      return { screen: 'no-git', output: 'git não encontrado no PATH. Instale o git (https://git-scm.com) e tente de novo.' };
    }

    const folders = this.deps.folders();
    const infos = await Promise.all(folders.map(async (f) => ({ f, info: await resolveRepo(f.path) })));
    const withGit = infos.filter((i): i is { f: (typeof folders)[number]; info: RepoInfo } => i.info !== null);
    if (withGit.length === 0) return { screen: 'not-a-repo' };

    let chosen = withGit.find((i) => i.info.root === this.selectedRoot);
    if (!chosen && folders.length === 1) chosen = withGit[0];
    if (!chosen) {
      const repos: RepoChoice[] = await Promise.all(
        infos.map(async ({ f, info }) => ({
          root: info?.root ?? f.path,
          name: f.name,
          branch: info?.branch ?? null,
          clean: info ? (await dirtyFiles(info.root)).length === 0 : false,
          hasGit: info !== null,
        })),
      );
      return { screen: 'pick-repo', repos };
    }
    this.selectedRoot = chosen.info.root;

    const settings = this.deps.settings();
    const root = chosen.info.root;
    const branch = chosen.info.branch;
    if (branch === null) {
      return { screen: 'error', message: 'O repositório está com HEAD destacado. Volte para uma branch e tente de novo.' };
    }
    const quiet: Reporter = () => {};

    if (this.operation === 'update') {
      const preview = await previewUpdate(this.ctx(root, quiet, signal));
      if (preview.blocked) return this.fromBlocked(preview.blocked);
      return this.ready({ operation: 'update', root, branch, targets: [], files: preview.files, behind: preview.behind, packageName: '', nameCheck: { ok: true } }, settings);
    }

    const dirty = await dirtyFiles(root);
    if (dirty.length > 0) return { screen: 'dirty', files: dirty };
    await fetchPrune(root, settings.remote, signal);
    const targets = await remoteBranches(root, settings.remote);
    if (targets.length === 0) return { screen: 'error', message: `O remoto ${settings.remote} não tem branches.`, operation: 'package' };
    const target =
      this.target && targets.includes(this.target)
        ? this.target
        : targets.includes('develop')
          ? 'develop'
          : (targets.find((t) => t !== branch) ?? targets[0]);
    this.target = target;
    if (!this.nameTouched) this.name = defaultPackageName(target, this.deps.now?.() ?? new Date());
    const nameCheck = await validateBranchName(root, settings.remote, this.name);
    const files = await diffFiles(root, `${settings.remote}/${target}`);
    return this.ready({ operation: 'package', root, branch, targets, target, files, behind: 0, packageName: this.name, nameCheck }, settings);
  }

  private ready(
    p: {
      operation: Operation;
      root: string;
      branch: string;
      targets: string[];
      target?: string;
      files: ReadyState['files'];
      behind: number;
      packageName: string;
      nameCheck: NameCheck;
    },
    settings: NormalizedSettings,
  ): ReadyState {
    return {
      screen: 'ready',
      operation: p.operation,
      repo: p.root,
      branch: p.branch,
      base: settings.baseBranch,
      remote: settings.remote,
      behind: p.behind,
      targets: p.targets,
      target: p.target,
      packageName: p.packageName,
      nameCheck: p.nameCheck,
      method: this.method,
      strategy: this.strategy ?? (settings.defaultStrategy === 'ask' ? 'none' : settings.defaultStrategy),
      files: p.files,
      backupFolder: settings.backupFolder,
    };
  }

  private patchReady(patch: Partial<ReadyState>): void {
    if (this.state.screen === 'ready') this.set({ ...this.state, ...patch });
  }

  private async setName(name: string): Promise<void> {
    if (this.state.screen !== 'ready') return;
    const seq = ++this.nameSeq;
    this.name = name;
    this.nameTouched = true;
    this.patchReady({ packageName: name });
    const nameCheck = await validateBranchName(this.state.repo, this.deps.settings().remote, name);
    if (seq !== this.nameSeq) return; // chegou uma digitação mais nova: esta resposta ficou velha
    this.patchReady({ packageName: name, nameCheck });
  }

  // ---------- execução ----------

  private stepsFor(ids: ('fetch' | 'backup' | 'apply' | 'push')[]): StepView[] {
    return ids.map((id) => ({ id, status: 'pending' as const }));
  }

  private reporter(operation: Operation): Reporter {
    return (e) => {
      this.deps.log(`[${e.step}] ${e.status}${e.detail ? ` — ${e.detail}` : ''}`);
      if (this.state.screen !== 'running') return;
      const steps = this.state.steps.map((s) =>
        s.id === e.step ? { ...s, status: e.status === 'start' ? ('active' as const) : e.status, detail: e.detail ?? s.detail } : s,
      );
      this.set({ screen: 'running', operation, steps });
    };
  }

  private async execute(operation: Operation, steps: StepView[], work: (ctx: RunContext) => Promise<OperationResult>): Promise<OperationResult> {
    this.running = true;
    const ac = new AbortController();
    this.abort = ac;
    this.set({ screen: 'running', operation, steps });
    try {
      return await work(this.ctx(this.selectedRoot!, this.reporter(operation), ac.signal));
    } catch (e) {
      return { kind: 'error', message: (e as Error).message };
    } finally {
      this.running = false;
      this.abort = undefined;
    }
  }

  private async run(): Promise<void> {
    const s = this.state;
    if (this.running || s.screen !== 'ready') return;
    this.running = true; // reserva já: um segundo clique não passa enquanto validamos o nome
    this.refreshAbort?.abort();
    this.refreshSeq++;
    const name = this.name;
    if (s.operation === 'package') {
      let check;
      try {
        check = await validateBranchName(s.repo, s.remote, name);
      } catch (e) {
        this.running = false;
        this.set({ screen: 'error', message: (e as Error).message, operation: 'package' });
        return;
      }
      if (!check.ok) {
        this.running = false;
        this.patchReady({ packageName: name, nameCheck: check });
        return;
      }
    }

    const result =
      s.operation === 'update'
        ? await this.execute('update', this.stepsFor(['fetch', 'backup', 'apply']), (ctx) =>
            updateLocal(ctx, { method: s.method, strategy: s.strategy }),
          )
        : await this.execute('package', this.stepsFor(['fetch', 'backup', 'apply']), (ctx) =>
            sendPackage(ctx, { target: s.target!, name, strategy: s.strategy }),
          );

    this.deps.log(`Resultado: ${result.kind}`);
    switch (result.kind) {
      case 'success':
        if (s.operation === 'update') this.set({ screen: 'success', operation: 'update', result });
        else this.set({ screen: 'ask-push', branch: result.branch!, target: s.target!, remote: s.remote, backupPath: result.backupPath });
        return;
      case 'conflict':
        this.set({ screen: 'conflict', conflictedFiles: result.conflictedFiles, backupPath: result.backupPath });
        return;
      case 'blocked':
        this.set(this.fromBlocked(result));
        return;
      case 'cancelled':
        await this.refresh();
        return;
      case 'error':
        this.set({ screen: 'error', message: result.message, operation: s.operation });
        return;
    }
  }

  private async answerPush(push: boolean): Promise<void> {
    const s = this.state;
    if (this.running || s.screen !== 'ask-push') return;
    if (!push) {
      this.set({ screen: 'success', operation: 'package', remote: s.remote, result: { kind: 'success', branch: s.branch, pushed: false, backupPath: s.backupPath } });
      return;
    }
    const result = await this.execute('package', this.stepsFor(['push']), (ctx) => pushPackage(ctx, s.branch));
    this.deps.log(`Resultado do push: ${result.kind}`);
    if (result.kind === 'success') {
      this.set({ screen: 'success', operation: 'package', remote: s.remote, result: { ...result, backupPath: s.backupPath } });
    } else if (result.kind === 'cancelled') {
      this.set(s);
    } else {
      const message = result.kind === 'error' ? result.message : 'O push não foi concluído.';
      this.set({ screen: 'error', message: `${message}\nA branch ${s.branch} continua apenas local.`, operation: 'package' });
    }
  }
}
