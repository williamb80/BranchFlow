import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('media/panel.css', 'utf8');
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

describe('media/panel.css', () => {
  it('não usa cores hexadecimais, rgb() nem hsl() literais', () => {
    expect(noComments).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(noComments).not.toMatch(/\brgba?\(/);
    expect(noComments).not.toMatch(/\bhsla?\(/);
  });

  it('toda var(--x) é --vscode-* ou um token derivado declarado em .panel', () => {
    const declared = new Set<string>();
    for (const m of noComments.matchAll(/(--[a-z0-9-]+)\s*:/gi)) declared.add(m[1]);
    const used = [...noComments.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(50);
    const bad = used.filter((v) => !v.startsWith('--vscode-') && !declared.has(v));
    expect(bad).toEqual([]);
  });

  it('respeita movimento reduzido e usa container queries', () => {
    expect(css).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(css).toContain('@container');
  });
});
