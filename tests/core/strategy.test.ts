import { describe, expect, it } from 'vitest';
import { COMMON_ARGS, strategyArgs, type OperationKind, type Strategy } from '../../src/core/strategy';

describe('strategyArgs', () => {
  const table: [OperationKind, Strategy, string[]][] = [
    ['update-merge', 'base', ['-X', 'theirs']],
    ['update-merge', 'mine', ['-X', 'ours']],
    ['update-rebase', 'base', ['-X', 'ours']],
    ['update-rebase', 'mine', ['-X', 'theirs']],
    ['package', 'base', ['-X', 'ours']],
    ['package', 'mine', ['-X', 'theirs']],
    ['update-merge', 'none', []],
    ['update-rebase', 'none', []],
    ['package', 'none', []],
  ];

  for (const [kind, strategy, expected] of table) {
    it(`${kind} + ${strategy} → ${JSON.stringify(expected)}`, () => {
      expect(strategyArgs(kind, strategy)).toEqual(expected);
    });
  }

  it('COMMON_ARGS usa o merge ort com histogram', () => {
    expect(COMMON_ARGS).toEqual(['-s', 'ort', '-X', 'histogram']);
  });
});
