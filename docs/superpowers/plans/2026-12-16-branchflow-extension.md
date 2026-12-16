# BranchFlow (extensão VS Code) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar o script `sync-branch.ps1` numa extensão do VS Code (painel na barra lateral) que atualiza a branch local com a base e prepara pacotes para outros ambientes, igual em Windows, macOS e Linux.

**Architecture:** Núcleo em TypeScript puro (`src/core`, sem importar `vscode`) que roda o `git` por `child_process.spawn` e é testado contra repositórios git temporários reais. Uma camada de host (`src/ext`) liga o núcleo às configurações e comandos do VS Code e mantém um estado de painel (`PanelState`). Um webview sem framework (`media/`) renderiza esse estado com a UI aprovada.

**Tech Stack:** TypeScript, esbuild, vitest, `fflate` (zip), `@vscode/codicons`, `@vscode/vsce`, `ovsx`, `@vscode/test-electron` (só no teste de fumaça), Playwright (já instalado, só para conferência visual).

**Spec:** `docs/superpowers/specs/2026-12-16-branchflow-design.md` (comportamento) e `docs/superpowers/design/design-spec.md` + `branchflow-ui-mockup.html` (interface; vencem em tudo que é visual). Script original de referência: `docs/reference/sync-branch.ps1` (versão condensada: os trechos omitidos estão resumidos em comentários; o comportamento completo está no spec).

## Global Constraints

- Motor do VS Code `^1.85`; só APIs públicas e estáveis (a extensão roda também em Cursor, VSCodium e Windsurf).
- Única dependência externa de execução: o `git` no PATH. Sem telemetria, sem chamadas de rede próprias.
- Mesmo comportamento no Windows, macOS e Linux; separador `/` dentro do zip; nada específico de SO.
- Interface e mensagens em português do Brasil.
- Argumentos comuns de merge/rebase: `-s ort -X histogram` (+ `-X theirs|ours` se houver estratégia).
- Padrões: `branchflow.baseBranch` = `master_hotfix`; `branchflow.remote` = `origin`; `branchflow.backupFolder` = `<diretório do usuário>/BranchFlow/backup`; `branchflow.backupsToKeep` = `3`.
- Nome da branch intermediária padrão: `pacote_<destino>_<yyyy_MM_dd_HH_mm>`. Mensagem do merge: `Merge de <origem> em <intermediária>`, com `--no-ff --no-edit`.
- Zip: `<pasta_backup>/<rebase|merge>/<yyyy_MM_dd_HH_mm_ss>.zip` com os arquivos diferentes (caminhos relativos ao repositório) + `arquivos_diferentes.txt`. Texto normalizado para UTF-8 sem BOM (UTF-8; se inválido, Windows-1252); binário (byte nulo nos primeiros 8 KB) copiado intacto; até 5 tentativas de leitura, 700 ms de espera; zip parcial removido em falha; sem diferenças = backup dispensado.
- Nunca fazer push sem confirmação explícita, nunca force-push. Falha ou conflito nunca deixa rebase/merge pela metade.
- Webview: só variáveis `--vscode-*` e `color-mix()` (nenhuma cor hexadecimal), ícones `@vscode/codicons` empacotados localmente (sem CDN), CSP com nonce.
- Distribuição: VS Code Marketplace e Open VSX.

## Review Focus

Entradas e falhas que o spec sugere mas nenhuma tarefa de comportamento cobriria sozinha; cada uma tem seu teste na tarefa dona.

1. Nomes de arquivo com espaços e acentos no diff (git escapa por padrão) → aparecem corretos em `diffFiles`, no zip e em `arquivos_diferentes.txt` (Task 2 e 4).
2. `origin/HEAD` e branches com `/` (`feature/x`) na lista de destinos: `HEAD` nunca aparece, `feature/x` aparece inteira (Task 2).
3. `git` pedindo senha/editor ou ausente: nunca pode travar esperando entrada; `git` ausente vira mensagem clara (Task 1).
4. Pasta aberta é subpasta do repositório, repositório sem o remoto configurado, ou sem a branch base: bloqueia com motivo, sem alterar nada (Task 2 e 5).
5. Duplo clique / segunda operação enquanto uma roda, e cancelamento no meio: só uma operação por vez; cancelar restaura o estado (Task 5, 6 e 7).

---

### Task 1: Esqueleto do projeto e executor do git

**Files:**
- Create: `package.json`, `tsconfig.json`, `esbuild.mjs`, `vitest.config.ts`, `.gitignore`, `.vscodeignore`, `src/core/git.ts`, `tests/core/git.test.ts`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces (`src/core/git.ts`):
  - `interface GitResult { code: number; stdout: string; stderr: string; aborted: boolean }`
  - `interface GitOptions { signal?: AbortSignal; input?: string }`
  - `function runGit(cwd: string, args: string[], opts?: GitOptions): Promise<GitResult>` — nunca lança por código de saída diferente de zero; lança `GitNotFoundError` se o executável não existe.
  - `class GitNotFoundError extends Error`
  - `function gitVersion(): Promise<string | null>` (null se ausente)
  - `function setGitPath(path: string | undefined): void` (usado em testes e na futura configuração `git.path`)

- [ ] **Step 1: Montar o projeto.** `package.json` com `engines.vscode ^1.85`, scripts `build` (esbuild), `test` (vitest run), `typecheck` (tsc --noEmit); devDependencies: typescript, esbuild, vitest, @types/node, @types/vscode@1.85; dependencies: `fflate`, `@vscode/codicons`. `tsconfig` com `strict`, `target ES2022`, `module ESNext`. `esbuild.mjs` empacota `src/ext/extension.ts` → `dist/extension.js` (cjs, external `vscode`).
- [ ] **Step 2: Escrever os testes que falham** em `tests/core/git.test.ts`: 
  - `runGit(tmp, ['--version'])` → `code === 0` e `stdout` começa com `git version`.
  - `runGit(tmp, ['rev-parse', 'HEAD'])` fora de repo → `code !== 0`, sem lançar.
  - `setGitPath('/nao/existe/git')` → `runGit` rejeita com `GitNotFoundError`; `gitVersion()` → `null`.
  - Abortar um `AbortController` durante `git -c alias.dorme='!sleep 5' dorme` → resolve em < 2 s com `aborted === true`.
  - Review Focus 3: um `git fetch` contra um remoto inexistente (`file:///nao/existe`) retorna `code !== 0` em < 5 s, sem prompt; e um alias `!env` (`git -c alias.amb='!env' amb`) mostra `GIT_TERMINAL_PROMPT=0` e `GIT_EDITOR=true` no `stdout`.
- [ ] **Step 3: Rodar `npx vitest run tests/core/git.test.ts`** e ver falhar (módulo não existe).
- [ ] **Step 4: Implementar `runGit`** com `spawn(gitPath, ['-c','core.quotepath=false', ...args], { cwd, env: {...process.env, GIT_TERMINAL_PROMPT:'0', GIT_EDITOR:'true', LC_ALL:'C'}, windowsHide: true })`, sem shell; ao abortar, `child.kill()` e resolver com `aborted: true`; `ENOENT` → `GitNotFoundError`.
- [ ] **Step 5: Rodar os testes** → PASS.
- [ ] **Step 6: CI.** `.github/workflows/ci.yml`: matriz `ubuntu-latest`, `macos-latest`, `windows-latest`; passos `npm ci`, `npm run typecheck`, `npm test`, `npm run build`.
- [ ] **Step 7: Commit** `git add -A && git commit -m "Scaffold project and git runner"`.

---

### Task 2: Consultas ao repositório

**Files:**
- Create: `src/core/repo.ts`, `tests/helpers/tmpRepo.ts`, `tests/core/repo.test.ts`

**Interfaces:**
- Consumes: `runGit` (Task 1).
- Produces (`tests/helpers/tmpRepo.ts`): `createRepo(): Promise<TmpRepo>` com `{ work: string; origin: string; git(...args): Promise<GitResult>; commit(file: string, content: string, msg: string): Promise<string>; cleanup(): Promise<void> }` — um bare `origin` + clone `work` com `user.name/email` configurados e branch padrão `main` já enviada.
- Produces (`src/core/repo.ts`):
  - `class GitError extends Error { code: number; stderr: string }`
  - `interface RepoInfo { root: string; branch: string | null; headSha: string }` (`branch === null` = HEAD destacado)
  - `resolveRepo(folder: string): Promise<RepoInfo | null>` — usa `rev-parse --show-toplevel`; `null` se não é repositório.
  - `dirtyFiles(root: string): Promise<string[]>` — `status --porcelain`, caminhos sem aspas.
  - `fetchPrune(root: string, remote: string, signal?: AbortSignal): Promise<void>` — lança `GitError`.
  - `remoteBranches(root: string, remote: string): Promise<string[]>` — nomes sem o prefixo do remoto, sem `HEAD`, ordem alfabética.
  - `remoteBranchExists(root: string, remote: string, branch: string): Promise<boolean>`
  - `localBranchExists(root: string, branch: string): Promise<boolean>`
  - `type FileStatus = 'M' | 'A' | 'D' | 'T' | 'U'` e `interface DiffEntry { path: string; status: FileStatus }`
  - `diffFiles(root: string, ref: string): Promise<DiffEntry[]>` — `diff --name-status -z --no-renames ref...HEAD` (renomeado vira `D` + `A`).

- [ ] **Step 1: Escrever os testes** em `tests/core/repo.test.ts` (cada um com `createRepo()`):
  - `resolveRepo` numa subpasta do clone devolve `root === work` (Review Focus 4); fora de repo devolve `null`; após `git checkout --detach`, `branch === null`.
  - `dirtyFiles` lista arquivo modificado e não rastreado; árvore limpa → `[]`; arquivo `"relatório final.txt"` volta sem aspas.
  - `remoteBranches` com `feature/x`, `develop` e `origin/HEAD` presente → `['develop','feature/x','main']` (Review Focus 2).
  - `remoteBranchExists(root,'origin','nao-existe')` → `false`; `fetchPrune` remove do local uma branch apagada no origin.
  - `diffFiles(root,'origin/main')` após um commit local que altera `a.txt`, remove `b.txt`, cria `"ação 1.txt"` → `[{path:'a.txt',status:'M'},{path:'ação 1.txt',status:'A'},{path:'b.txt',status:'D'}]` (Review Focus 1).
- [ ] **Step 2: Rodar** `npx vitest run tests/core/repo.test.ts` → FAIL.
- [ ] **Step 3: Implementar** as funções acima em `src/core/repo.ts` e o helper `tmpRepo.ts`; `diffFiles` interpreta a saída `-z` (status e caminho separados por NUL).
- [ ] **Step 4: Rodar** → PASS. **Step 5: Commit** `"Add repository queries"`.

---

### Task 3: Estratégia de conflito e nome da branch intermediária

**Files:**
- Create: `src/core/strategy.ts`, `src/core/branchName.ts`, `tests/core/strategy.test.ts`, `tests/core/branchName.test.ts`

**Interfaces:**
- Consumes: `localBranchExists`, `remoteBranchExists` (Task 2), `runGit` (Task 1).
- Produces (`strategy.ts`):
  - `type Strategy = 'none' | 'base' | 'mine'` (`base` = prevalece a base/destino; `mine` = prevalece a sua)
  - `type OperationKind = 'update-rebase' | 'update-merge' | 'package'`
  - `const COMMON_ARGS = ['-s','ort','-X','histogram']`
  - `strategyArgs(kind: OperationKind, strategy: Strategy): string[]`
- Produces (`branchName.ts`):
  - `defaultPackageName(target: string, now: Date): string`
  - `type NameCheck = { ok: true } | { ok: false; reason: 'empty'|'spaces'|'invalid-chars'|'invalid-edge'|'exists-local'|'exists-remote'; message: string }`
  - `validateBranchName(root: string, remote: string, name: string): Promise<NameCheck>`

- [ ] **Step 1: Testes de estratégia** (tabela): `update-merge` + `base` → `['-X','theirs']`; `update-merge` + `mine` → `['-X','ours']`; `update-rebase` + `base` → `['-X','ours']`; `update-rebase` + `mine` → `['-X','theirs']` (papéis invertidos no rebase); `package` + `base` → `['-X','ours']`; `package` + `mine` → `['-X','theirs']`; qualquer tipo + `none` → `[]`.
- [ ] **Step 2: Testes de nome:** `defaultPackageName('develop', new Date(2026,11,16,14,5))` → `'pacote_develop_2026_12_16_14_05'`; destino com `/` (`release/1.0`) vira `pacote_release-1.0_…` (troca `/` por `-`). `validateBranchName` com repositório temporário: `''` → `empty`; `'a b'` → `spaces`; `'a~b'`, `'a..b'`, `'a:b'` → `invalid-chars`; `'/x'`, `'x.'`, `'x.lock'`, `'-x'` → `invalid-edge`; nome de branch local existente → `exists-local`; nome existente só no origin → `exists-remote`; `'pacote_develop_2026_12_16_14_05'` → `ok`. Cada `message` em português e específica (ex.: contém o texto `já existe`).
- [ ] **Step 3: Rodar** → FAIL. **Step 4: Implementar.** `invalid-chars`/`invalid-edge` decididos por regras próprias antes de confirmar com `git check-ref-format --branch`.
- [ ] **Step 5: Rodar** → PASS. **Step 6: Commit** `"Add strategy mapping and branch name validation"`.

---

### Task 4: Backup em zip

**Files:**
- Create: `src/core/backup.ts`, `tests/core/backup.test.ts`

**Interfaces:**
- Consumes: `diffFiles`, `DiffEntry` (Task 2).
- Produces:
  - `normalizeText(bytes: Uint8Array): Uint8Array` — regras do Global Constraints (binário intacto; BOM removido; Windows-1252 se UTF-8 inválido).
  - `interface BackupResult { zipPath: string; fileCount: number }`
  - `createBackup(opts: { root: string; kind: 'rebase' | 'merge'; ref: string; backupFolder: string; now?: Date; retryDelayMs?: number }): Promise<BackupResult | null>` — `null` quando não há diferenças.
  - `pruneBackups(backupFolder: string, kind: 'rebase' | 'merge', keep: number): Promise<string[]>` — apaga os `.zip` mais antigos da pasta do tipo (ordem pelo nome do arquivo) e devolve os caminhos apagados.
  - `defaultBackupFolder(): string` → `<homedir>/BranchFlow/backup`.

- [ ] **Step 1: Testes:**
  - `normalizeText` com BOM+UTF-8 `"olá"` → bytes de `"olá"` sem BOM; com bytes Windows-1252 de `"olá"` (`6f 6c e1`) → UTF-8 `"olá"`; com byte nulo no início → mesmo array.
  - `createBackup` com 1 arquivo modificado e 1 apagado: zip em `<pasta>/merge/2026_12_16_14_05_09.zip` (com `now` fixo); lido com `fflate.unzipSync` contém `a.txt` (versão do working tree, UTF-8 sem BOM), `arquivos_diferentes.txt` com `a.txt` e `b.txt` (o removido marcado, por exemplo `b.txt (removido)`), e **não** contém `b.txt`; entradas com `/`, nunca `\`.
  - Arquivo `"ação 1.txt"` aparece com o nome correto no zip e na lista (Review Focus 1).
  - Sem diferenças → retorna `null` e não cria pasta nem arquivo.
  - Falha no meio (arquivo ilegível: simular removendo permissão no POSIX; em Windows pular com `it.skipIf`) → nenhum `.zip` parcial permanece.
  - `pruneBackups(pasta,'merge',3)` com 5 zips de nomes crescentes apaga os 2 mais antigos; zips da pasta `rebase` ficam intactos; `keep` maior que o total apaga nada.
  - Link simbólico no diff não derruba o backup (é ignorado ou copiado como arquivo, sem lançar).
- [ ] **Step 2: Rodar** → FAIL. **Step 3: Implementar** com `fflate` (`zipSync`), leitura com até 5 tentativas e `retryDelayMs` (padrão 700) para erros `EBUSY/EPERM`; escrita em arquivo temporário renomeado ao final (garante que não sobra zip parcial).
- [ ] **Step 4: Rodar** → PASS. **Step 5: Commit** `"Add zip backup with pruning"`.

---

### Task 5: Operação "Atualizar branch local"

**Files:**
- Create: `src/core/types.ts`, `src/core/preflight.ts`, `src/core/updateLocal.ts`, `tests/core/updateLocal.test.ts`

**Interfaces:**
- Consumes: `repo.ts` (Task 2), `strategyArgs`/`COMMON_ARGS` (Task 3), `createBackup`/`pruneBackups` (Task 4), `runGit` (Task 1).
- Produces (`types.ts`):
  - `interface CoreSettings { baseBranch: string; remote: string; backupFolder: string; backupsToKeep: number }`
  - `type StepId = 'fetch' | 'backup' | 'apply' | 'push'`
  - `type Reporter = (e: { step: StepId; status: 'start' | 'done' | 'fail'; detail?: string }) => void`
  - `interface RunContext { root: string; settings: CoreSettings; reporter: Reporter; signal?: AbortSignal; now?: () => Date }`
  - `type BlockReason = 'not-a-repo' | 'dirty-tree' | 'detached-head' | 'on-base' | 'remote-branch-missing'`
  - `type OperationResult =` `{ kind: 'success'; backupPath?: string; branch?: string; pushed?: boolean; before?: string; after?: string }` `| { kind: 'conflict'; conflictedFiles: string[]; backupPath?: string }` `| { kind: 'blocked'; reason: BlockReason; message: string; files?: string[] }` `| { kind: 'cancelled'; backupPath?: string }` `| { kind: 'error'; message: string; backupPath?: string }`
- Produces (`preflight.ts`): `preflight(root: string, remote: string, targetBranch: string, opts: { forbidOnBranch?: string }): Promise<Extract<OperationResult,{kind:'blocked'}> | null>` — verifica, nesta ordem: repositório, HEAD destacado, árvore limpa (lista os arquivos), branch atual = base (`on-base`, só se `forbidOnBranch`), `remoteBranchExists` (depois de `fetchPrune`).
- Produces (`updateLocal.ts`):
  - `previewUpdate(ctx: RunContext): Promise<{ blocked?: BlockedResult; files: DiffEntry[] }>` — faz o `fetchPrune` e lista `origin/<base>...HEAD`.
  - `updateLocal(ctx: RunContext, opts: { method: 'rebase' | 'merge'; strategy: Strategy }): Promise<OperationResult>`

- [ ] **Step 1: Testes** (repositório temporário com `origin/master_hotfix`, `baseBranch: 'master_hotfix'`):
  - Árvore suja → `blocked/dirty-tree` com a lista; `git log` e working tree inalterados.
  - HEAD destacado → `blocked/detached-head`; estando em `master_hotfix` → `blocked/on-base`; remoto sem `master_hotfix` → `blocked/remote-branch-missing`; remoto configurado inexistente (`remote: 'xyz'`) → `error` com mensagem, sem lançar (Review Focus 4).
  - Merge sem conflito: `success`, o commit da base entra na branch, existe commit de merge, um zip em `<pasta>/merge/`.
  - Rebase sem conflito: `success`, histórico linear com a base como ancestral, zip em `<pasta>/rebase/`, `before !== after`.
  - Conflito com estratégia `none`: resultado `conflict` com os arquivos em conflito; depois, `git status --porcelain` vazio, `rev-parse HEAD` igual ao de antes, **nenhum** `.git/rebase-merge` nem `MERGE_HEAD` (testar rebase e merge).
  - Conflito com `base` resolve a favor da base; com `mine` a favor da sua (verificar conteúdo do arquivo, nos dois métodos — confirma a inversão do rebase).
  - Sem diferenças → `success` sem `backupPath` e sem `.zip`.
  - Cancelar (`AbortController.abort()` ) com um hook `pre-merge-commit` que dorme (`sleep 5`), em merge: resultado `cancelled`, estado restaurado como no conflito (pular em Windows apenas se `sh` não existir).
  - Após sucesso, só os 3 backups mais recentes do tipo permanecem (`backupsToKeep: 3`, rodar 4 vezes com `now` diferentes injetado via `ctx`).
  - `reporter` recebe, em ordem, `fetch`, `backup`, `apply` com `start` e `done`.
- [ ] **Step 2: Rodar** → FAIL. **Step 3: Implementar** `types.ts`, `preflight.ts`, `updateLocal.ts`. Em erro/conflito/cancelamento: `git rebase --abort` ou `git merge --abort` conforme o método; conflito é identificado por `git diff --name-only --diff-filter=U` antes do abort. O backup é calculado **antes** da operação (como no script) sobre `origin/<base>...HEAD`.
- [ ] **Step 4: Rodar** → PASS. **Step 5: Commit** `"Add update-local operation"`.

---

### Task 6: Operação "Enviar pacote"

**Files:**
- Create: `src/core/sendPackage.ts`, `tests/core/sendPackage.test.ts`

**Interfaces:**
- Consumes: tudo da Task 5 (`RunContext`, `OperationResult`, `preflight`), `validateBranchName`, `strategyArgs('package', …)`, `createBackup` (kind `merge`).
- Produces:
  - `previewPackage(ctx: RunContext, target: string): Promise<{ blocked?: BlockedResult; files: DiffEntry[] }>` (`origin/<target>...HEAD`)
  - `sendPackage(ctx: RunContext, opts: { target: string; name: string; strategy: Strategy }): Promise<OperationResult>` — em sucesso devolve `{ kind: 'success', branch: name, pushed: false, backupPath }` e o usuário já está de volta na branch original.
  - `pushPackage(ctx: RunContext, branch: string): Promise<OperationResult>` — `git push -u <remote> <branch>`; falha → `error` e a branch continua local.

- [ ] **Step 1: Testes:**
  - Sucesso: branch `pacote_x` criada a partir de `origin/develop`, com commit de merge cuja mensagem é `Merge de <branch-original> em pacote_x`; `HEAD` volta à branch original; a branch original tem o mesmo SHA de antes; zip em `<pasta>/merge/`.
  - Conflito: `conflict`; a branch `pacote_x` **não** existe; `HEAD` e SHA da branch original inalterados; sem `MERGE_HEAD`. Com `strategy: 'mine'` o conteúdo da sua branch prevalece; com `base` o do destino.
  - Nome já existente local ou remoto, ou inválido → `error` com a mensagem do `validateBranchName`, antes de criar qualquer coisa.
  - Destino inexistente → `blocked/remote-branch-missing`; HEAD destacado e árvore suja → `blocked`.
  - Cancelar durante o merge (hook `pre-merge-commit` dormindo) → `cancelled`, branch `pacote_x` apagada, usuário na branch original.
  - `pushPackage` com sucesso: `git ls-remote origin pacote_x` mostra a branch, e `pushed: true`; com o origin removido do disco → `error` e a branch local `pacote_x` permanece; o usuário continua na branch original.
  - Destino com barra (`release/1.0`) funciona de ponta a ponta (Review Focus 2).
- [ ] **Step 2: Rodar** → FAIL. **Step 3: Implementar.** Fluxo: preflight → `fetchPrune` → validar nome → backup → `checkout -b name origin/target` → `merge <shaOrigem> <COMMON_ARGS> <strategyArgs> --no-ff --no-edit -m "..."` → `checkout <branchOriginal>`. Em qualquer falha após criar a branch: `merge --abort`, `checkout <branchOriginal>` (ou o SHA), `branch -D name`.
- [ ] **Step 4: Rodar** → PASS. **Step 5: Commit** `"Add send-package operation"`.

---

### Task 7: Host da extensão: configurações, estado e comandos

**Files:**
- Create: `src/ext/settings.ts`, `src/ext/protocol.ts`, `src/ext/controller.ts`, `src/ext/extension.ts`, `tests/ext/settings.test.ts`, `tests/ext/controller.test.ts`
- Modify: `package.json` (contributes: comandos, configuração)

**Interfaces:**
- Consumes: núcleo inteiro (Tasks 1–6).
- Produces (`settings.ts`): `normalizeSettings(raw: Record<string, unknown>): CoreSettings & { defaultStrategy: 'ask' | Strategy }` (pura; valores inválidos caem no padrão; `backupsToKeep` mínimo 1); `readSettings(): ...` (lê `vscode.workspace.getConfiguration('branchflow')`).
- Produces (`protocol.ts`):
  - `type PanelState` — união discriminada por `screen`: `'no-git'` (`output`), `'not-a-repo'`, `'pick-repo'` (`repos: {root,name,branch,clean,hasGit}[]`), `'dirty'` (`files`), `'ready'` (`operation: 'update'|'package'`, `repo`, `branch`, `base`, `targets: string[]`, `target?`, `packageName`, `nameCheck`, `method`, `strategy`, `files`, `backupFolder`), `'running'` (`steps`, `operation`), `'ask-push'` (`branch`, `target`, `backupPath?`), `'success'`, `'conflict'` (`conflictedFiles`, `backupPath?`), `'error'` (`message`).
  - `type ToHost` (mensagens do webview): `ready`, `selectRepo`, `switchOperation`, `setMethod`, `setStrategy`, `setTarget`, `setName`, `run`, `cancel`, `answerPush { push: boolean }`, `dismiss`, `refresh`, `openOutput`, `openSettings`, `copyPath`, `revealPath`.
  - `type ToWebview = { type: 'state'; state: PanelState }`.
- Produces (`controller.ts`): `class BranchFlowController { constructor(deps: ControllerDeps); getState(): PanelState; handle(msg: ToHost): Promise<void>; onState(cb): Disposable }` onde `ControllerDeps` injeta workspace folders, settings, saída de log e `now()`, de modo que os testes não precisam do VS Code. Garante **uma operação por vez** (mensagens `run` durante `running` são ignoradas).
- Comandos em `package.json`: `branchflow.updateLocal` ("BranchFlow: Atualizar branch local com a base"), `branchflow.sendPackage` ("BranchFlow: Enviar pacote para ambiente"), `branchflow.refresh`, `branchflow.openSettings`. Configuração: `baseBranch`, `remote`, `backupFolder`, `backupsToKeep`, `defaultMergeStrategy` (valores `ask`, `none`, `base`, `mine` — **chamada do plano:** o spec dizia `none | theirs | ours` com `none` = perguntar; os valores seguem os rótulos por resultado aprovados na interface e `ask` assume o papel de perguntar), todas com descrição em português.

- [ ] **Step 1: Testes de `normalizeSettings`:** vazio → padrões do Global Constraints; `backupsToKeep: 0` → `1`; `defaultMergeStrategy: 'foo'` → `'ask'`.
- [ ] **Step 2: Testes do controller** (repositórios temporários + deps falsas):
  - Sem `git` (`setGitPath` inválido) → `screen: 'no-git'`; pasta sem git → `'not-a-repo'`; duas pastas → `'pick-repo'`; uma só pasta com git → vai direto a `'ready'`.
  - Árvore suja → `'dirty'` com os arquivos; após limpar e `refresh` → `'ready'`.
  - `setName` inválido → `ready.nameCheck.ok === false` e `run` não faz nada.
  - `run` em `update` com merge feliz → passa por `running` e termina em `success`; em conflito → `conflict` e repositório restaurado.
  - `run` duas vezes seguidas → só uma operação roda (Review Focus 5); `cancel` durante `running` → volta a `screen: 'ready'` com o repositório restaurado.
  - Fluxo de pacote: `run` → `ask-push` → `answerPush {push:false}` → `success` com branch local; `push:true` → `success` com `pushed`.
  - `defaultMergeStrategy: 'mine'` preseleciona a estratégia; `'ask'` começa em `none`.
- [ ] **Step 3: Rodar** → FAIL. **Step 4: Implementar.** `extension.ts`: `activate` verifica `gitVersion()`, cria o controller, registra os comandos (que focam a view e trocam a operação) e um `OutputChannel` "BranchFlow" que recebe o log de cada comando git executado; mensagens do log em português.
- [ ] **Step 5: Rodar** → PASS. **Step 6: Commit** `"Add extension host, settings and controller"`.

---

### Task 8: Painel (webview) — telas de preparo

**Files:**
- Create: `media/panel.css`, `src/webview/render.ts`, `src/webview/main.ts`, `src/ext/panelProvider.ts`, `tests/webview/render.test.ts`, `tests/webview/css.test.ts`
- Modify: `esbuild.mjs` (segundo bundle `src/webview/main.ts` → `dist/panel.js`, copia `@vscode/codicons` para `dist/codicons/`), `package.json` (contributes: `viewsContainers.activitybar`, `views`)

**Interfaces:**
- Consumes: `PanelState`, `ToHost`, `ToWebview` (Task 7).
- Produces (`render.ts`): `renderPanel(state: PanelState): string` — função pura que devolve o HTML do painel; `main.ts` aplica o HTML, preserva o foco (guarda `data-fid` do elemento ativo e não re-renderiza o campo de nome a cada tecla) e traduz eventos em `ToHost`.
- Produces (`panelProvider.ts`): `class PanelProvider implements vscode.WebviewViewProvider` — HTML com CSP e nonce, `localResourceRoots` só `dist/`, repassa mensagens ao controller e o estado ao webview.

- [ ] **Step 1: Testes de render** (strings): para cada tela deste task — `no-git`, `not-a-repo`, `pick-repo`, `dirty` (formulário presente mas `inert`), `ready` update, `ready` package, `ready` com `nameCheck` inválido (campo com `aria-invalid="true"` e `role="alert"`, botão primário `disabled`), `ready` com 0 arquivos (botão "Já está atualizada" desabilitado e "Backup dispensado") — o HTML contém os textos em português e rótulos de estratégia "Prevalece a base" / "Prevalece a sua" (no pacote, "Prevalece o destino") com o chip da flag (`-X ours`/`-X theirs`) correto para o tipo de operação.
- [ ] **Step 2: Teste de CSS (`css.test.ts`):** `media/panel.css` não contém cores hexadecimais (`/#[0-9a-fA-F]{3,8}\b/`) nem `rgb(`/`hsl(` literais; toda `var(--…)` de cor começa com `--vscode-` ou é um token derivado declarado em `.panel`; contém `@media (prefers-reduced-motion: no-preference)` e `@container`.
- [ ] **Step 3: Rodar** → FAIL. **Step 4: Implementar.** Portar o CSS "PARTE 3" e os templates do mockup (`docs/superpowers/design/branchflow-ui-mockup.html`) para `panel.css` e `render.ts`, trocando os SVG inline por `<i class="codicon codicon-…">`; abas com `role=tablist`; radios nativos; rodapé fixo com a ação primária e a legenda de segurança.
- [ ] **Step 5: Rodar** → PASS. **Step 6: Conferência visual:** `node tools/preview.mjs` gera `/tmp`-equivalente (no scratchpad) um HTML por tela × tema (Dark Modern, Light Modern, Alto Contraste) reaproveitando as variáveis do mockup, e captura com Playwright (`deviceScaleFactor: 2`); comparar à mão com `docs/superpowers/design/screenshots/` e corrigir diferenças de espaçamento, contraste e truncamento em 250 px.
- [ ] **Step 7: Commit** `"Add webview panel: setup screens"`.

---

### Task 9: Painel — execução, push, sucesso, conflito e cancelar

**Files:**
- Modify: `src/webview/render.ts`, `src/webview/main.ts`, `media/panel.css`, `tools/preview.mjs`
- Create: `tests/webview/render-run.test.ts`

**Interfaces:**
- Consumes: `PanelState` variantes `running`, `ask-push`, `success`, `conflict`, `error` (Task 7).
- Produces: telas e interações para essas variantes (nenhum tipo novo).

- [ ] **Step 1: Testes de render:**
  - `running`: lista de etapas com `aria-current="step"` na ativa, região `aria-live="polite"`, texto "tudo é desfeito se falhar", botão "Cancelar e restaurar".
  - `ask-push`: banner de sucesso, o comando `git push -u origin <branch>` visível e dois botões "Enviar agora (push)" e "Deixar local".
  - `success` (atualizar e pacote, enviado e local): "Backup salvo" com copiar caminho e mostrar na pasta; no pacote local, o comando para enviar depois.
  - `conflict`: banner de erro `role="alert"` com "nada foi alterado", checklist de itens restaurados, arquivos em conflito com a letra `C`, backup preservado, botão "Voltar e ajustar".
  - `error`: mensagem e botão para abrir o Output.
- [ ] **Step 2: Rodar** → FAIL. **Step 3: Implementar** as telas; botões enviam `run`, `cancel`, `answerPush`, `dismiss`, `copyPath`, `revealPath`, `openOutput`; durante `running` a view fica `inert` exceto "Cancelar e restaurar"; animações só em `prefers-reduced-motion: no-preference`.
- [ ] **Step 4: Rodar** → PASS. **Step 5: Conferência visual** com `tools/preview.mjs` para as 5 telas × 4 temas × larguras 250 e 400 px; ajustar o que estiver feio, cortado ou ilegível.
- [ ] **Step 6: Commit** `"Add webview panel: run, push, result screens"`.

---

### Task 10: Empacotamento, teste de fumaça e publicação

**Files:**
- Create: `README.md`, `CHANGELOG.md`, `media/icon.png`, `tests/smoke/run.ts`, `tests/smoke/suite.ts`, `.github/workflows/release.yml`
- Modify: `package.json` (`publisher`, `displayName`, `description`, `categories`, `icon`, `repository`, scripts `package`, `smoke`), `.vscodeignore`, `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: extensão completa. Nenhuma interface nova.

- [ ] **Step 1: Teste de fumaça** (`@vscode/test-electron`, VS Code 1.85 e o mais recente): ativa `branchflow`, confirma que os 4 comandos estão registrados e que a view `branchflow.panel` abre num repositório temporário sem lançar erro.
- [ ] **Step 2: Empacotar.** `npm run package` (`vsce package`) gera o `.vsix`; verificar que contém `dist/extension.js`, `dist/panel.js`, `dist/codicons/` e `media/panel.css`, e **não** contém `src/`, `tests/`, `docs/`.
- [ ] **Step 3: README em português:** o que faz, as duas operações, configurações, requisito (`git`), como a estratégia de conflito é descrita, onde ficam os backups, e como instalar de `.vsix`, Marketplace e Open VSX.
- [ ] **Step 4: CI:** adicionar o `smoke` (ubuntu com `xvfb-run`) e `npm run package` à matriz.
- [ ] **Step 5: Release.** `release.yml` em tags `v*`: empacota, publica com `vsce publish` (secret `VSCE_PAT`) e `ovsx publish` (secret `OVSX_PAT`) e anexa o `.vsix` ao release. **Pré-requisito do dono do repositório (fora do plano):** criar o publicador no Marketplace e o namespace no Open VSX, gerar os dois tokens e gravar os secrets; o valor de `publisher` em `package.json` é decidido por ele.
- [ ] **Step 6: Verificação final:** `npm run typecheck && npm test && npm run build && npm run package` limpos; instalar o `.vsix` num VS Code limpo e percorrer à mão as duas operações num repositório de teste.
- [ ] **Step 7: Commit** `"Add packaging, smoke test and release workflow"`.
