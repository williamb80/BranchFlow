# BranchFlow — Especificação de design da interface (webview da barra lateral)

Referência visual: `branchflow-ui-mockup.html` (autocontido; seletor de tela/tema/largura no topo). Screenshots em `screenshots/`.
O mockup é a fonte da verdade do CSS: o construtor pode portar os blocos `PARTE 3` (CSS da UI) e as funções de template quase sem mudança.

## 1. Princípios visuais

1. **Calma e clareza**: uma decisão por vez, de cima para baixo (repositório, operação, método, conflito, arquivos, backup, executar). Ação principal sempre no rodapé fixo.
2. **Tema é do usuário**: zero cor fixa. Toda cor vem de `--vscode-*`; tons intermediários via `color-mix(in srgb, ...)` sobre essas variáveis.
3. **Estado nunca só por cor**: todo estado tem ícone + texto (check, aviso, erro, letra M/A/D/U/C nos arquivos).
4. **Segurança visível**: o usuário sempre vê o que será feito (flag real do git, arquivos, backup) e que conflito desfaz tudo.
5. **Nativo, mas refinado**: aparência de extensão de primeira linha (cartões com borda sutil, selos, microtransições), sem fugir da linguagem do VS Code (título da view em caixa-alta, botões, ícones codicon).

## 2. Escala

**Espaçamento (grade 4/8)**: 4 · 8 · 12 · 16 · 20 · 24 · 32. Padding lateral da view 16; espaço entre seções 16; padding interno de cartões 12 (cartões de resumo 16); gap de ícone+texto 6–8.

**Raios**: 4 (chips de código, selos de status), 6 (botões, campos, ícones-botão), 10 (cartões, listas, banners, grupos).

**Tipografia** (fonte do VS Code, sem fontes de SO):
| Uso | Tamanho / peso |
|---|---|
| Título da view | 11px / 600 / caixa-alta / tracking .08em (`--vscode-sideBarTitle-foreground`) |
| Rótulo de seção | 10.5px / 600 / caixa-alta / tracking .09em / `descriptionForeground` |
| Texto base | `--vscode-font-size` (13px) / 400, line-height 1.5 |
| Título de cartão/herói | 13–15px / 600 |
| Ajuda e legendas | 11.5–12px / `descriptionForeground` |
| Branches, hashes, flags, caminhos | `--vscode-editor-font-family`, 11–12px |

Ícones 16px, traço 1.25 (equivalentes a codicons: `git-branch`, `git-merge`, `package`, `archive`, `check`, `error`, `warning`, `info`, `folder-opened`, `refresh`, `settings-gear`, `output`/`terminal`, `cloud-upload`, `discard`, `copy`, `lock`, `repo`). No produto real use `@vscode/codicons` (CSS local, empacotado, sem CDN) e as mesmas classes `codicon-*`. O mockup usa SVG inline equivalente só por ser autocontido.

## 3. Variáveis `--vscode-*` usadas

| Variável | Para quê |
|---|---|
| `--vscode-font-family`, `--vscode-font-size`, `--vscode-editor-font-family` | Fontes da UI e das refs/código |
| `--vscode-foreground` | Texto principal; base de `color-mix` para superfícies (5–9%) e linhas (9–15%) |
| `--vscode-descriptionForeground` | Texto secundário, rótulos, legendas |
| `--vscode-sideBar-background` | Fundo da view; base dos mixes |
| `--vscode-sideBar-foreground`, `--vscode-sideBar-border`, `--vscode-sideBarTitle-foreground` | Texto/borda/título da view |
| `--vscode-editor-background`, `--vscode-panel-border` | Somente moldura do mockup |
| `--vscode-focusBorder` | Anel de foco; cor de seleção (cartão/radio marcado) |
| `--vscode-contrastBorder`, `--vscode-contrastActiveBorder` | Alto contraste: bordas reais e seleção (fallback para o mix padrão quando indefinidas) |
| `--vscode-button-background/foreground/hoverBackground` | Botão primário; também matiz do cartão de contexto |
| `--vscode-button-secondaryBackground/Foreground/HoverBackground` | Botão secundário |
| `--vscode-input-background/foreground/border/placeholderForeground` | Campo de nome da branch |
| `--vscode-inputValidation-errorBackground/errorBorder` | Campo inválido |
| `--vscode-dropdown-background/foreground/border` | Seletor de branch de destino |
| `--vscode-errorForeground` | Erro/conflito (ícone, borda, texto misturado 72% com foreground p/ contraste) |
| `--vscode-testing-iconPassed` | Sucesso |
| `--vscode-editorWarning-foreground` | Aviso (árvore suja, aviso do rebase) |
| `--vscode-textLink-foreground` | Links, "Mostrar todos", tom informativo |
| `--vscode-list-hoverBackground` | Hover de linhas de arquivo |
| `--vscode-badge-background/foreground` | Contador de arquivos |
| `--vscode-progressBar-background` | Barra fina de progresso sob o título |
| `--vscode-textCodeBlock-background` | Chips de branch, `<code>`, flags, terminal |
| `--vscode-toolbar-hoverBackground` | Hover dos ícones-botão |
| `--vscode-gitDecoration-modified/added/deleted/untrackedResourceForeground` | Letras M/A/D/U dos arquivos |
| `--vscode-activityBar-*`, `--vscode-statusBar-*` | Somente moldura do mockup |

No webview real essas variáveis são injetadas pelo VS Code e mudam ao trocar de tema sem recarregar. Para alto contraste, o VS Code põe a classe `vscode-high-contrast` (e `vscode-light`/`vscode-dark`) no `body`; a UI usa isso só para reforçar bordas (2px nos banners, contorno no botão primário).

**Tokens derivados** (declarados no `.panel`): `--surface` (fg 5% sobre fundo), `--surface-hi` (9%), `--line` (`contrastBorder` ou fg 15%), `--line-soft` (9%), `--sel` (`contrastActiveBorder` ou `focusBorder`), `--err-text`. Tom de banner/selo/etapa = `color-mix(tom 10–16%, fundo)` p/ fundo, `35–40%` p/ borda.

## 4. Componentes

- **Cabeçalho (título da view)**: 35px; "BRANCHFLOW" + 3 ícones-botão 28px (atualizar estado, abrir Output, configurações). Barra de progresso de 2px logo abaixo (só avança durante execução).
- **Cartão de contexto**: repositório (tile + nome + caminho truncado), selo de estado ("Árvore limpa" / "N alterações" / "Em execução") e duas linhas "Sua branch" / "Base" (ou "Destino" / "Nova branch") com chips mono. Gradiente sutil do `button-background` a 13%.
- **Abas de operação** (Atualizar | Enviar pacote): grupo segmentado com `role=tablist`; aba ativa "levanta" (fundo da view + anel + sombra leve). Setas esq/dir alternam. Ícones somem <290px.
- **Seletor segmentado Rebase/Merge**: dois cartões-radio (radio nativo escondido; funciona com setas/espaço). Selecionado: borda `--sel` + fundo 12% + check no canto + ícone colorido. Abaixo, nota explicativa que troca conforme a opção; no Rebase, borda esquerda de aviso e linha "Evite em branch já publicada".
- **Estratégia em conflito**: lista de 3 radios em linha (Nenhuma / Prevalece a base|destino / Prevalece a sua) com a flag real do git em chip mono à direita (`-X ours`, `-X theirs`). Ver decisão 3.
- **Dropdown de destino**: `<select>` nativo estilizado (ícone de branch à esquerda, chevron à direita), lista de `origin/<branch>` em ordem alfabética. Mantém acessibilidade e teclado nativos; o popup é do SO/Chromium e usa `color-scheme` + cores `dropdown-*`.
- **Campo da branch intermediária**: input mono, botão "restaurar padrão" embutido, validação ao digitar (sem perder cursor), mensagem sempre visível (válido = check; inválido = ícone de erro + texto + borda/fundo de erro, `aria-invalid`, `role=alert`). Botão primário desabilitado enquanto inválido. Mensagens: vazio, espaços, caracteres proibidos (`~ ^ : ? * [ \ ..`), início/fim inválido (`/ . -`, `.lock`), já existe local/remoto.
- **Lista de arquivos**: cabeçalho com contador; 5 linhas visíveis + "Mostrar todos (N)" (expande até 244px com rolagem). Linha 30px: letra de status (M/A/D/U/C em selo), nome em destaque + pasta em cinza (some <290px), removidos riscados. Tooltip com caminho completo. Subtítulo `origin/<base>...HEAD`.
- **Cartão de backup**: borda tracejada, ícone, "Backup antes de alterar" + pasta, botão para trocar pasta. Variante "dispensado" (sólida, cinza) quando 0 arquivos. Pós-execução: "Backup salvo" + copiar caminho + mostrar na pasta.
- **Barra de etapas**: lista vertical com conector. Ícone circular por estado: pendente (ícone da etapa, cinza), ativa (spinner + halo), concluída (check verde + conector verde), falha (erro). Subtexto mono (comando/tamanho). Cartão com "N de 4". `aria-live=polite`, `aria-current=step`.
- **Banners**: ícone + título 600 + texto. Tons: ok / aviso / erro / info; fundo 10%, borda 40%, texto sempre `foreground` (contraste garantido). `role=alert` para erro/aviso, `role=status` para ok.
- **Herói**: selo circular 56px com ícone, anéis suaves, título e uma frase (sucesso, pastas, sem git, git ausente).
- **Botões**: 34px, raio 6. Primário (cheio, `button-*`, destaque interno superior), secundário (`button-secondary*`), link. Largura total na view; pares lado a lado só se couber (empilham <300px). Desabilitado = 50% + `cursor:not-allowed` (e texto explica por quê no legenda).
- **Rodapé fixo**: borda superior + sombra suave; botão(ões) + legenda de 1 linha.
- **Toast**: pílula discreta para "Caminho copiado"/"Estado atualizado" (`role=status`).

## 5. Estados e telas

| Estado | Conteúdo principal | Ação principal |
|---|---|---|
| Pronto · Atualizar | contexto, abas, método, conflito, arquivos, backup | "Atualizar com rebase/merge" |
| Pronto · Enviar pacote | destino, nome, conflito, arquivos, backup | "Criar pacote" |
| Pasta sem git | herói aviso + nota | "Abrir outra pasta…" / verificar |
| Git não encontrado | herói erro + saída do terminal + 2 passos | "Baixar o Git"; `git.path`; verificar |
| Árvore suja | banner aviso + lista de pendentes; formulário abaixo esmaecido e `inert` | "Verificar novamente"; abrir Controle do Código-Fonte |
| Executando | contexto "Em execução", etapas, aviso "tudo é desfeito se falhar" | "Cancelar e restaurar" |
| Perguntar push | banner ok + cartão com comando `git push -u` | "Enviar agora (push)" / "Deixar local" |
| Sucesso (atualizar) | herói, chips, antes/depois (hash), backup | "Concluir" |
| Sucesso (pacote) | herói enviado ou "criado (local)", origem/destino, comando para enviar depois, backup | "Concluir" |
| Conflito abortado | banner erro "nada foi alterado", checklist do que foi desfeito, arquivos em conflito (C), backup preservado | "Voltar e ajustar" / ver Output |
| Nome inválido | campo em erro com mensagem específica | primário desabilitado |
| Várias pastas | lista de repositórios (branch + estado); sem git = desabilitado | "Continuar com <repo>" |
| 0 arquivos | estado vazio positivo, "Backup dispensado" | primário desabilitado "Já está atualizada" |

## 6. Microinterações

- Hover: fundo +4% nos cartões/linhas; ícones-botão ganham `toolbar-hoverBackground`.
- Seleção de cartão/radio: borda, fundo e check transitam em 150ms; ponto do radio escala.
- Entrada de tela: seções sobem 6px e aparecem com atraso de 40ms em cascata (350ms).
- Etapas: spinner gira, halo pulsa; ao concluir o ícone vira check verde e o conector se preenche. Barra de progresso do topo avança em 500ms.
- Botões: `translate 1px` ao pressionar; seta do "Mostrar todos" gira 180°.
- **`prefers-reduced-motion`**: as animações de entrada, giro, halo e "pop" só existem dentro de `@media (prefers-reduced-motion: no-preference)`. No modo reduzido o spinner vira um arco estático (o texto e `aria-current` indicam andamento) e as transições de cor continuam (não são movimento).

## 7. Acessibilidade

- Foco visível em tudo (anel 2px `focusBorder`, offset 2); radios nativos escondidos mas focáveis, com anel no cartão via `:has(:focus-visible)`.
- Ordem de tabulação = ordem visual; rodapé por último. Abas com setas; grupos com `role=radiogroup`.
- Alvos: botões 34px, ícones-botão 28px (mín. 24px WCAG 2.2), linhas de radio 40px.
- Contraste: texto sempre `foreground`/`descriptionForeground`; tons de estado entram misturados ao foreground quando usados como texto (ex.: `--err-text`). Verificado visualmente nos 5 temas; o alvo é 4.5:1 texto e 3:1 componentes. Atenção: alguns temas terceiros têm `descriptionForeground` fraco (comportamento do tema, não da UI).
- Não depender só de cor: letras de status, ícones em banners/selos/etapas, texto "(local)/(enviado)".
- Alto contraste: bordas viram `contrastBorder`, seleção `contrastActiveBorder`, banners com borda 2px do tom, botão primário com contorno interno.
- Leitores de tela: `aria-live` nas etapas, `role=alert` em erros/conflito, `aria-invalid` + `aria-describedby` no nome, `aria-label` nas letras de status, ícones decorativos `aria-hidden`.
- Largura 250–420px testada (container query `@container panel`): <290px esconde pasta das linhas, subtítulos das opções e ícones das abas, empilha botões lado a lado; <270px cartões Rebase/Merge viram coluna única. Nada rola na horizontal; textos longos truncam com reticências e `title`.

## 8. Decisões e porquês

1. **Estratégia descrita pelo resultado, flag mostrada ao lado.** "Prevalece a base" / "Prevalece a sua" (no pacote: "…o destino") em vez de theirs/ours cru. O chip mostra a flag real já corrigida: no rebase os papéis se invertem, e no pacote a "sua" é `theirs` (merge da sua branch dentro do destino). Porquê: theirs/ours confundem até quem conhece git; o usuário escolhe a intenção e o BranchFlow acerta a flag.
2. **Rodapé fixo com a ação primária + legenda de segurança.** A ação principal fica sempre visível mesmo com lista longa, e a legenda reforça "backup antes, conflito desfaz tudo". Porquê: tira a ansiedade da operação destrutiva-aparente.
3. **Uma coluna, de cima para baixo, com abas só para a operação.** Em 250–400px formulários em duas colunas não funcionam; as duas operações compartilham o mesmo esqueleto (contexto, estratégia, arquivos, backup) para a pessoa ganhar memória muscular.
4. **Cartões-radio e linhas-radio nativos (não botões customizados).** Teclado e leitor de tela de graça; visual refinado por `:has()` sem JS de estado.
5. **Etapas em lista vertical com conector, no lugar de só uma barra.** Mostra exatamente qual comando está rodando (fetch, backup, rebase/merge) e dá confiança; a barra fina no topo é um reforço.
6. **Conflito é um estado de "tudo bem, nada mudou".** Banner de erro, mas o conteúdo principal é a checklist verde do que foi restaurado; o backup continua visível. Porquê: o medo real é "quebrei meu repositório?".
7. **Árvore suja bloqueia sem esconder o formulário.** Formulário esmaecido e `inert` abaixo do aviso, para o usuário ver o que o espera depois de limpar.
8. **Push é uma decisão própria**, tela dedicada após o merge com o comando exato e a opção "Deixar local" tão fácil quanto "Enviar".
9. **`<select>` nativo para destino.** Lista de remotas pode ser longa; o nativo oferece digitação para buscar. Alternativa futura: quick pick do VS Code se passar de ~20 branches.
10. **Mockup usa SVG inline, produto usa codicons.** Mesma semântica de nomes (`data-codicon`).

## 9. Notas para o construtor

- Mensagens do host para o webview: estado (`repo`, `cleanTree`, `files`, `branches`, `settings`), progresso (`step`, `detail`), resultado (`success|conflict|error` + dados). A UI é função pura do estado; o mockup `R[...]` mostra um template por estado.
- Preserve foco após re-render (o mockup guarda `data-fid` do elemento ativo) e não re-renderize o campo de nome a cada tecla.
- CSP do webview: sem `unsafe-inline` de script; os estilos do mockup podem virar arquivo `.css` com nonce.
- Pontos que dependem de decisão do dono do produto estão no relatório de entrega (rótulos de estratégia; texto de empty state; push/cancelar).
