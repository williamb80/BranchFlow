# BranchFlow

Atualize a sua branch com a base e prepare pacotes para os outros ambientes, sem sair do VS Code e sem decorar comandos do Git. Funciona igual no Windows, no macOS e no Linux, e também no Cursor, VSCodium e Windsurf.

Tudo é perguntado no painel da barra lateral — nada de prompts no terminal.

## O que ele faz

### 1. Atualizar a branch local com a base
Traz o que há de novo em `origin/<base>` (padrão `master_hotfix`) para a sua branch, por **rebase** ou **merge**. Antes de mexer em qualquer coisa, o BranchFlow:

- confere que não há alterações não commitadas;
- busca as novidades do remoto (`git fetch --prune`);
- lista os arquivos que diferem e gera um **backup em .zip** deles.

Se acontecer um conflito (ou você cancelar), a operação é **desfeita** e a sua branch volta exatamente ao que era.

### 2. Enviar pacote para um ambiente
Cria uma branch intermediária a partir de `origin/<destino>` (por exemplo `develop`), faz o merge da sua branch nela (`--no-ff`) e só então pergunta se você quer dar **push**. O nome padrão é `pacote_<destino>_<aaaa_MM_dd_HH_mm>`, e você pode editá-lo. Ao final você volta para a sua branch original.

O BranchFlow **nunca** faz push sem você confirmar e **nunca** usa force-push.

## Estratégia de conflito
Você escolhe como resolver conflitos automaticamente. O painel mostra a flag real do Git para cada escolha, já ajustada ao tipo de operação:

| Escolha | Atualizar (merge) | Atualizar (rebase) | Pacote |
|---|---|---|---|
| Nenhuma (conflito cancela) | — | — | — |
| Prevalece a base / o destino | `-X theirs` | `-X ours` | `-X ours` |
| Prevalece a sua | `-X ours` | `-X theirs` | `-X theirs` |

No rebase os papéis de `ours`/`theirs` se invertem no Git; o BranchFlow faz essa troca por você.

## Backups
Cada operação com diferenças salva um zip em `<pasta de backup>/<rebase|merge>/<aaaa_MM_dd_HH_mm_ss>.zip`, com os arquivos diferentes (caminhos relativos ao repositório) e um `arquivos_diferentes.txt`. Os textos são gravados em UTF-8 sem BOM. O BranchFlow mantém os **3 backups mais recentes** de cada tipo (configurável) e apaga os mais antigos.

Padrão da pasta: `<sua pasta de usuário>/BranchFlow/backup`.

## Configurações
| Configuração | Padrão | Descrição |
|---|---|---|
| `branchflow.baseBranch` | `master_hotfix` | Branch base usada em "Atualizar" |
| `branchflow.remote` | `origin` | Nome do remoto |
| `branchflow.backupFolder` | *(pasta do usuário)*`/BranchFlow/backup` | Onde ficam os backups |
| `branchflow.backupsToKeep` | `3` | Backups mantidos por tipo |
| `branchflow.defaultMergeStrategy` | `ask` | Estratégia pré-selecionada: `ask`, `none`, `base` ou `mine` |

## Requisitos
- `git` instalado e no `PATH` (o BranchFlow não instala nada). Se não for encontrado, o painel avisa e oferece o link de download.
- VS Code 1.85 ou superior (ou um fork compatível).

## Instalação
- **VS Code Marketplace:** procure por *BranchFlow* na aba de extensões.
- **Open VSX** (Cursor, VSCodium, Windsurf): procure por *BranchFlow* na loja da sua ferramenta.
- **Arquivo `.vsix`:** em Extensões → `⋯` → *Instalar do VSIX…*, ou
  ```bash
  code --install-extension branchflow-0.0.1.vsix
  ```

## Desenvolvimento
```bash
npm install
npm test            # núcleo e painel, contra repositórios git temporários reais
npm run build       # gera dist/
npm run package     # gera o .vsix e confere o conteúdo
npm run smoke       # teste de fumaça dentro do VS Code (baixa o VS Code; no Linux use xvfb-run)
npm run preview     # capturas de tela do painel em vários temas e larguras
```

O núcleo (`src/core`) é TypeScript puro e não importa `vscode`; ele chama o `git` por `child_process` sem shell. A camada `src/ext` liga o núcleo ao VS Code e `src/webview` desenha o painel.
