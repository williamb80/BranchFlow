#Requires -Version 5.1
<#
.SYNOPSIS
    Sincroniza a branch de trabalho local com a master_hotfix (rebase/merge) e
    prepara pacotes para os demais ambientes em uma branch intermediária.
    Execução 100% local, exceto o push final (que pede confirmação).
.NOTES
    REFERÊNCIA: script original que o BranchFlow substitui. Não é executado pela extensão.
    Salvar este arquivo em UTF-8 COM BOM para os emojis funcionarem no PowerShell 5.1.
    Os arquivos do backup são gravados em UTF-8 SEM BOM.
    O arquivo de configuração (sync-branch.config.json) é criado na mesma pasta do script.
#>

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$HotfixBranch = 'master_hotfix'
$HotfixRef    = "origin/$HotfixBranch"
$CommonArgs   = @('-s', 'ort', '-X', 'histogram')
$ScriptDir    = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath   = Join-Path $ScriptDir 'sync-branch.config.json'

# ---------- Git ----------

function Invoke-Git {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$GitArgs)
    $ErrorActionPreference = 'Continue'
    $out = & git @GitArgs 2>&1
    [pscustomobject]@{ Code = $LASTEXITCODE; Output = @($out) }
}

function Assert-CleanTree {
    $r = Invoke-Git status --porcelain
    if ($r.Output.Count -gt 0 -and $r.Output[0]) {
        throw "Faça commit ou stash antes de continuar. Nada foi alterado."
    }
}

function Update-Origin {
    $r = Invoke-Git fetch --prune origin
    if ($r.Code -ne 0) { throw "Falha no fetch: $($r.Output -join ' ')" }
}

function Get-DiffFiles($ref) {
    $r = Invoke-Git diff --name-only "$ref...HEAD"
    if ($r.Code -ne 0) { throw "Falha ao listar diferenças: $($r.Output -join ' ')" }
    @($r.Output | Where-Object { $_ -and $_.ToString().Trim() -ne '' })
}

# ---------- Backup ----------

function Get-BackupBytes($path) {
    $bytes = [System.IO.File]::ReadAllBytes($path)

    # Binário (byte nulo nos primeiros 8 KB): copia sem alterar
    $len = [Math]::Min($bytes.Length, 8192)
    for ($i = 0; $i -lt $len; $i++) {
        if ($bytes[$i] -eq 0) { return ,$bytes }
    }

    # Texto: remove BOM, decodifica (UTF-8 ou Windows-1252) e regrava em UTF-8 sem BOM
    $start = 0
    if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
        $start = 3
    }
    $count = $bytes.Length - $start
    try {
        $text = (New-Object System.Text.UTF8Encoding($false, $true)).GetString($bytes, $start, $count)
    }
    catch {
        $text = [System.Text.Encoding]::GetEncoding(1252).GetString($bytes, $start, $count)
    }
    return ,((New-Object System.Text.UTF8Encoding($false)).GetBytes($text))
}

# Backup: <pasta_backup>\<rebase|merge>\yyyy_MM_dd_HH_mm_ss.zip com os arquivos
# diferentes (caminhos relativos ao repositório) + arquivos_diferentes.txt.
# Sem diferenças: backup dispensado. Falha no meio: o zip parcial é removido.

# ---------- Textos educativos (ajuda do script original) ----------

function Show-RebaseMergeHelp {
    # 🔁 REBASE (opção 1)
    #   • Tira seus commits locais que ainda não estão na master_hotfix
    #     e os reaplica por cima dela, um a um.
    #   • O histórico fica linear (sem commit de merge), porém os commits
    #     recebem NOVOS hashes.
    #   • ⚠️  Reescreve histórico: evite se a branch já foi enviada (push)
    #     e outras pessoas a usam.
    # 🔀 MERGE (opção 2)
    #   • Cria um commit novo de 'merge' unindo sua branch à master_hotfix.
    #   • Seus commits originais são preservados, com os mesmos hashes.
    #   • O histórico fica mais ramificado, mas é seguro para branches
    #     já publicadas.
    # 🛟 Em qualquer um dos dois: se houver conflito, o script aborta
    #    a operação e restaura o estado anterior. Nada é perdido.
}

function Show-StrategyHelp {
    # 🟢 theirs: em conflito, prevalece a versão da master_hotfix (a que está chegando).
    # 🔵 ours:   em conflito, prevalece a sua versão (a que você já tem).
    # ⚠️  No REBASE os papéis se invertem:
    #    'ours' = master_hotfix (base) e 'theirs' = seu commit sendo reaplicado.
    # 💡 Sem estratégia, qualquer conflito interrompe a operação e é abortado.
}

# ---------- Opção 1: atualizar branch local ----------
#   Assert-CleanTree; Update-Origin; exige origin/master_hotfix;
#   estratégia opcional (-X theirs|ours); lista arquivos diferentes; backup (kind = rebase|merge);
#   git <rebase|merge> origin/master_hotfix -s ort -X histogram [-X estratégia];
#   em erro/conflito: git <rebase|merge> --abort.

# ---------- Opção 2: enviar pacote ----------
#   Assert-CleanTree; Update-Origin; destino (ex.: develop) deve existir em origin;
#   nome da intermediária padrão: pacote_<destino>_yyyy_MM_dd_HH_mm (editável; check-ref-format;
#   rejeita nome já existente local ou remoto); estratégia opcional; lista arquivos diferentes
#   (origin/<destino>...HEAD); backup (kind = merge); git checkout -b <inter> origin/<destino>;
#   git merge <sha-origem> -s ort -X histogram [-X estratégia] --no-ff --no-edit
#       -m "Merge de <branch-original> em <inter>";
#   falha: merge --abort, checkout <sha-origem>, branch -D <inter>;
#   sucesso: pergunta se faz git push -u origin <inter>; volta à branch original.
