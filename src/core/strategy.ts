/**
 * Estratégia de conflito pelo resultado desejado:
 * - none: nenhuma (qualquer conflito aborta)
 * - base: prevalece a base (ou o destino, no pacote)
 * - mine: prevalece a sua versão
 */
export type Strategy = 'none' | 'base' | 'mine';

export type OperationKind = 'update-rebase' | 'update-merge' | 'package';

export const COMMON_ARGS: string[] = ['-s', 'ort', '-X', 'histogram'];

/**
 * Traduz a escolha para a opção -X do git. Os papéis de ours/theirs dependem da operação:
 * - merge da base na sua branch: theirs = base
 * - rebase: invertido (ours = base, theirs = seu commit reaplicado)
 * - pacote (merge da sua branch no destino): theirs = sua, ours = destino
 */
export function strategyArgs(kind: OperationKind, strategy: Strategy): string[] {
  if (strategy === 'none') return [];
  const baseIsTheirs = kind === 'update-merge';
  const wantsTheirs = strategy === 'base' ? baseIsTheirs : !baseIsTheirs;
  return ['-X', wantsTheirs ? 'theirs' : 'ours'];
}
