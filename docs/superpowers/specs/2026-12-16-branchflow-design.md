# BranchFlow — Design

Data: 2026-12-16 · Status: aguardando aprovação

## Intenção e porquê

Hoje o fluxo existe como um script PowerShell (`sync-branch.ps1`) que:
1. Atualiza a branch de trabalho local com `origin/master_hotfix` (rebase ou merge).
2. Prepara um "pacote" para os demais ambientes: cria uma branch intermediária a
   partir de `origin/<destino>`, faz merge da branch de trabalho nela e,
   opcionalmente, envia (push).

O objetivo é transformar isso numa **extensão do VS Code** para que qualquer
pessoa da equipe use o mesmo fluxo, **sem depender de PowerShell**, com a **mesma
experiência em Windows, macOS e Linux**, em ambiente corporativo ou pessoal.

## Objetivos

- Reproduzir fielmente as duas operações do script, com as mesmas proteções:
  árvore limpa obrigatória, `git fetch --prune`, backup antes de alterar,
  aborto automático e restauração do estado em caso de conflito/erro.
- Interface nativa do VS Code (paleta de comandos, caixas de seleção/entrada,
  barra de progresso, painel de saída).
- Comportamento idêntico nos três sistemas operacionais.
- Funcionar em máquinas corporativas restritas: sem telemetria, sem rede além
  do que o próprio `git` já usa, sem instalar nada além do `git`.

## Não objetivos (versão 1)

- API exportada para outras extensões (a lógica ficará separada da interface
  para permitir isso depois).
- Resolução interativa de conflitos (conflito continua = aborta e restaura).
- Visualização gráfica de histórico/branches.
- Suporte a múltiplas pastas de trabalho na mesma execução (usa-se um
  repositório por vez; ver "Repositório alvo").

## Anti-objetivos

- Qualquer operação que deixe o repositório num estado intermediário
  (rebase/merge pela metade) após falha.
- Push sem confirmação explícita do usuário.
- Divergir do comportamento do script sem decisão registrada aqui.

## Abordagens consideradas

1. **TypeScript chamando o `git` por linha de comando, zip em JavaScript — ESCOLHIDA.**
   Igual em todos os SOs; mantém `-s ort -X histogram`, `-X theirs`, `-X ours`;
   só exige o `git`.
2. Extensão chamando o script PowerShell: exige PowerShell 7 em Mac/Linux, pode
   ser bloqueado em ambiente corporativo, prompts incompatíveis. Descartada.
3. `isomorphic-git` / API Git do VS Code: não suportam as estratégias de merge
   usadas. Descartada.

## Comportamento (decidido)

### Comandos
- `BranchFlow: Atualizar branch local com a base` (rebase ou merge)
- `BranchFlow: Enviar pacote para ambiente`
- Disponíveis na paleta de comandos e numa visão na barra lateral.

### Atualizar branch local
1. Exige árvore limpa (lista os arquivos pendentes e para, sem alterar nada).
2. `git fetch --prune origin`; falha se `origin/<base>` não existir.
3. Usuário escolhe **Rebase** ou **Merge** (cada opção com explicação curta,
   equivalente ao texto de ajuda do script).
4. Pergunta se quer estratégia `-X theirs` ou `-X ours` (com a ressalva de que
   no rebase os papéis se invertem).
5. Mostra os arquivos diferentes (`origin/<base>...HEAD`) e gera o backup zip.
6. Executa `git <rebase|merge> origin/<base> -s ort -X histogram [-X estratégia]`.
   Em erro/conflito: `--abort` e mensagem clara.

### Enviar pacote
1. Exige árvore limpa; `git fetch --prune`.
2. Usuário informa a branch de destino (lista as branches remotas para escolha);
   valida que `origin/<destino>` existe.
3. Nome da branch intermediária: padrão `pacote_<destino>_<yyyy_MM_dd_HH_mm>`,
   editável; valida com `git check-ref-format` e rejeita nome já existente
   local ou remotamente.
4. Estratégia opcional `-X theirs|ours`.
5. Mostra os arquivos diferentes e gera backup.
6. Cria a branch a partir de `origin/<destino>`, faz
   `merge --no-ff --no-edit -m "Merge de <origem> em <intermediária>"` do
   commit de origem. Em erro/conflito: aborta, volta ao commit original e
   apaga a intermediária.
7. Pergunta se envia (`git push -u origin <intermediária>`). Se não, fica local.
8. Ao final, o usuário volta à branch de trabalho original.

### Backup
- Zip em `<pasta_backup>/<merge|rebase>/<yyyy_MM_dd_HH_mm_ss>.zip` contendo os
  arquivos diferentes (caminhos relativos ao repositório) mais
  `arquivos_diferentes.txt`.
- Sem diferenças: backup dispensado.
- Arquivos de texto são normalizados para UTF-8 sem BOM (UTF-8 ou, se inválido,
  Windows-1252); binários (byte nulo nos primeiros 8 KB) copiados sem alteração.
- Arquivos em uso: até 5 tentativas com espera de 700 ms.
- Falha no meio: o zip parcial é removido.
- Pasta padrão independente de SO: `<diretório do usuário>/BranchFlow/backup`
  (o padrão `C:\temp\backup` só funciona no Windows). Configurável.

### Configurações (VS Code settings, escopo de usuário/workspace)
- `branchflow.baseBranch` (padrão `master_hotfix`)
- `branchflow.backupFolder` (padrão acima)
- `branchflow.defaultMergeStrategy` (`none` | `theirs` | `ours`; `none` = perguntar)
- Substituem o `sync-branch.config.json`; o caminho do código-fonte passa a ser
  a pasta aberta no VS Code.

### Repositório alvo
- Usa a pasta de workspace aberta; com várias pastas, pergunta qual usar.
- Se não for repositório git, avisa e não faz nada.

### Mensagens e idioma
- Textos em português do Brasil, como no script (emojis dos logs ficam no
  painel de saída; nas caixas de diálogo, texto simples).

## Restrições

- Requer `git` instalado e no PATH (verificado na ativação, com mensagem clara).
- Sem telemetria e sem chamadas de rede próprias.
- Mesmo comportamento no Windows, macOS e Linux (sem caminhos ou comandos
  específicos de SO; separadores sempre `/` dentro do zip).
- Em ambientes remotos (WSL/SSH/Codespaces) a extensão roda onde está o
  repositório, então o `git` usado é o do ambiente remoto.

## Decisões do construtor (propostas, a validar)

- Linguagem/ferramentas: TypeScript, `esbuild` para empacotar, `vitest` ou
  similar para testes, `yazl` (ou equivalente) para o zip.
- Estrutura: núcleo sem dependência do VS Code (`git`, `backup`, `operações`)
  e camada fina de interface; testes do núcleo contra repositórios git
  temporários reais.
- Execução de git via `child_process.spawn` (argumentos em lista, sem shell).
- Distribuição: gerar `.vsix` (publicação no Marketplace fica fora do escopo
  inicial).

## Deixado ao construtor

Nomes de arquivos/módulos, layout exato da visão lateral, textos finos das
mensagens, versão mínima do VS Code, escolha das bibliotecas de teste e zip.

## Decisões adicionais (após revisão do construtor) — escolhas do autor, a validar

- **Fonte da verdade:** o `sync-branch.ps1` colado pelo usuário na conversa. Uma
  cópia vai para `docs/reference/sync-branch.ps1` como primeiro passo do plano;
  em divergência com este documento, vale este documento.
- **Origem do pacote:** o `HEAD` da branch local atual; `<origem>` na mensagem
  de merge é o nome dessa branch. HEAD destacado: recusa com mensagem clara.
  Em "Atualizar", se a branch atual for a própria base: recusa.
- **Conteúdo do backup:** a versão do working tree (a sua), calculada **antes**
  da operação, como no script. Arquivos removidos no diff aparecem em
  `arquivos_diferentes.txt` marcados como removidos e não entram no zip.
  Links simbólicos e submódulos: copiados como estão ou ignorados, sem falhar.
  Desfazer a partir do backup está fora da versão 1.
- **Erros além de conflito:** falha antes de qualquer alteração (fetch, validação,
  zip) não altera nada. Cancelar um prompt não altera nada. Push que falha
  mantém a branch intermediária local, devolve o usuário à branch original e
  avisa.
- **Remoto:** nova configuração `branchflow.remote` (padrão `origin`).
- **Rebase de branch já publicada:** o aviso do script é mantido na explicação
  da opção; a extensão nunca faz force-push nem oferece push em "Atualizar".
- **Lista de destinos:** todas as branches remotas, em ordem alfabética, sem
  filtro (a base inclusive).

## Interface (aprovada pelo usuário)

- Painel único na barra lateral (webview), uma coluna, ação primária fixa no
  rodapé. Mockup clicável: `docs/superpowers/design/branchflow-ui-mockup.html`;
  especificação: `docs/superpowers/design/design-spec.md`; telas de exemplo em
  `docs/superpowers/design/screenshots/`. Em divergência, o design-spec vence
  para tudo que é visual.
- Só variáveis `--vscode-*` e `color-mix()` (nenhuma cor fixa), para adaptar-se
  a qualquer tema, inclusive alto contraste. Ícones: `@vscode/codicons`
  empacotados localmente (sem CDN).
- Estratégia de conflito exibida pelo resultado ("Prevalece a base" / "a sua" /
  "o destino"), com a opção real do git ao lado; o comportamento é o do script.
- Destino do pacote: lista simples; acima de ~20 branches remotas, busca por
  digitação.
- Seletor de repositório só quando há várias pastas abertas.

## Decisões do usuário (rodada interativa)

- **Distribuição:** VS Code Marketplace **e** Open VSX.
- **Editores:** VS Code, Cursor, VSCodium e Windsurf. Consequência: usar apenas
  APIs públicas e estáveis do VS Code, versão mínima do motor conservadora
  (proposta: `^1.85`), sem dependência de recursos exclusivos da Microsoft.
- **Backups:** manter os **3 mais recentes** (por tipo: `rebase` e `merge`),
  apagando os mais antigos automaticamente; o número é configurável
  (`branchflow.backupsToKeep`, padrão 3).
- **Cancelar durante a execução:** a tela avisa que tudo é desfeito em caso de
  falha, **e oferece a opção de restaurar** caso necessário. Leitura do autor
  (a validar): o botão "Cancelar e restaurar" fica na versão 1; cancelar
  interrompe o git e restaura o estado anterior, como no caso de conflito.
