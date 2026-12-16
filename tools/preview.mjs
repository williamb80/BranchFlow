// Conferência visual: gera um HTML por tela × tema e captura com Playwright.
// Uso: node tools/preview.mjs [pasta-de-saída]   (padrão: ./.preview, ignorada pelo git)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createRequire } from 'node:module';

// Playwright vem pré-instalado no ambiente (fora do package.json); require respeita NODE_PATH.
const { chromium } = createRequire(import.meta.url)('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] ?? '.preview');
await mkdir(out, { recursive: true });

// 1) render.ts → módulo ESM temporário
const mod = resolve(out, 'render.mjs');
await build({ entryPoints: [resolve(root, 'src/webview/render.ts')], bundle: true, format: 'esm', platform: 'node', outfile: mod });
const { renderPanel } = await import(pathToFileURL(mod).href);

// 2) variáveis de tema do mockup aprovado (PARTE 2)
const mock = (await readFile(resolve(root, 'docs/superpowers/design/branchflow-ui-mockup.html'), 'utf8')).split('\n');
const themeCss = mock.slice(67, 155).join('\n').replace(/\.vsc/g, '.vsc');
const cssUrl = pathToFileURL(resolve(root, 'media/panel.css')).href;
const iconUrl = pathToFileURL(resolve(root, 'node_modules/@vscode/codicons/dist/codicon.css')).href;

const ready = {
  screen: 'ready', operation: 'update', repo: '/home/dev/loja-checkout', branch: 'feature/checkout-v2', base: 'master_hotfix', remote: 'origin', behind: 3,
  targets: ['desenvolvimento', 'homologacao', 'master_hotfix', 'producao', 'release/2026.12'], target: 'homologacao',
  packageName: 'pacote_homologacao_2026_12_16_14_32', nameCheck: { ok: true }, method: 'rebase', strategy: 'none',
  backupFolder: '/home/dev/BranchFlow/backup',
  files: [['M', 'src/checkout/CartService.cs'], ['M', 'src/checkout/PaymentGateway.cs'], ['A', 'src/checkout/PixProvider.cs'], ['M', 'src/web/Views/Cart.cshtml'], ['D', 'src/legacy/OldBoleto.cs'], ['M', 'config/appsettings.json'], ['A', 'tests/PixProviderTests.cs']].map(([status, path]) => ({ status, path })),
};
const screens = {
  'ready-update': ready,
  'ready-package': { ...ready, operation: 'package', method: 'merge' },
  'ready-invalid': { ...ready, operation: 'package', method: 'merge', packageName: 'pacote homologacao 2026', nameCheck: { ok: false, reason: 'spaces', message: 'O nome não pode ter espaços.' } },
  'ready-zero': { ...ready, files: [] },
  dirty: { screen: 'dirty', files: ['src/checkout/Totals.cs', 'src/web/Views/Cart.cshtml', 'scratch/notas.txt'] },
  'pick-repo': { screen: 'pick-repo', repos: [
    { root: 'C:\\dev\\loja-checkout', name: 'loja-checkout', branch: 'feature/checkout-v2', clean: true, hasGit: true },
    { root: 'C:\\dev\\loja-api', name: 'loja-api', branch: 'hotfix/nfe', clean: false, hasGit: true },
    { root: 'C:\\dev\\docs-site', name: 'docs-site', branch: null, clean: false, hasGit: false }] },
  'not-a-repo': { screen: 'not-a-repo' },
  'no-git': { screen: 'no-git', output: 'comando não encontrado' },
  running: { screen: 'running', operation: 'package', steps: [
    { id: 'fetch', status: 'done', detail: 'git fetch --prune origin' }, { id: 'backup', status: 'done', detail: '12 arquivos · 84 KB' },
    { id: 'apply', status: 'active', detail: 'git merge --no-ff --no-edit' }] },
  'ask-push': { screen: 'ask-push', remote: 'origin', branch: 'pacote_homologacao_2026_12_16_14_32', target: 'homologacao', backupPath: '/home/dev/BranchFlow/backup/merge/2026_12_16_14_32_08.zip' },
  'success-update': { screen: 'success', operation: 'update', result: { kind: 'success', before: 'a91c3e2', after: '7be04d9', backupPath: '/home/dev/BranchFlow/backup/rebase/2026_12_16_14_32_08.zip' } },
  'success-local': { screen: 'success', operation: 'package', result: { kind: 'success', branch: 'pacote_homologacao_2026_12_16_14_32', pushed: false, backupPath: '/home/dev/BranchFlow/backup/merge/2026_12_16_14_32_08.zip' } },
  conflict: { screen: 'conflict', conflictedFiles: ['src/checkout/CartService.cs', 'config/appsettings.json'], backupPath: '/home/dev/BranchFlow/backup/merge/2026_12_16_14_32_08.zip' },
  error: { screen: 'error', message: 'O push foi recusado pelo remoto.\nA branch pacote_x continua apenas local.' },
};
const themes = { 'dark-modern': 'vscode-dark', 'light-modern': 'vscode-light', monokai: 'vscode-dark', hc: 'vscode-high-contrast' };
const widths = [250, 320, 400];

const browser = await chromium.launch();
const written = [];
for (const [sname, state] of Object.entries(screens)) {
  for (const [theme, cls] of Object.entries(themes)) {
    for (const w of widths) {
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${iconUrl}"><link rel="stylesheet" href="${cssUrl}"><style>${themeCss}
        body{margin:0;background:var(--vscode-sideBar-background)} .vsc{width:${w}px;height:760px;display:flex;font-family:var(--vscode-font-family)}</style></head>
        <body class="${cls}"><div class="vsc" data-theme="${theme}"><div id="root">${renderPanel(state)}</div></div></body></html>`;
      const file = resolve(out, `${sname}-${theme}-${w}.html`);
      await writeFile(file, html);
      const page = await browser.newPage({ viewport: { width: w, height: 760 }, deviceScaleFactor: 2 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(pathToFileURL(file).href);
      await page.evaluate(() => document.fonts.ready);
      const png = file.replace('.html', '.png');
      await page.screenshot({ path: png });
      await page.close();
      written.push(png);
    }
  }
}
await browser.close();
console.log(written.length + ' capturas em ' + out);
