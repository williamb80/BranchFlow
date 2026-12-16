// Confere o conteúdo do .vsix: o que precisa ir e o que não pode ir.
import { readFileSync, readdirSync } from 'node:fs';
import { unzipSync } from 'fflate';

const file = readdirSync('.').filter((f) => f.endsWith('.vsix')).sort().pop();
if (!file) throw new Error('nenhum .vsix encontrado; rode "npm run package"');
const names = Object.keys(unzipSync(new Uint8Array(readFileSync(file)))).map((n) => n.replace(/^extension\//, ''));

const must = ['package.json', 'dist/extension.js', 'dist/panel.js', 'dist/panel.css', 'dist/codicons/codicon.css', 'dist/codicons/codicon.ttf', 'media/panel.css', 'media/icon.png', 'readme.md'];
const mustNot = [/^src\//, /^tests\//, /^docs\//, /^node_modules\//, /^\.github\//, /^tools\//, /\.map$/, /^\.superpowers\//, /^\.claude\//];

const problems = [
  ...must.filter((m) => !names.includes(m)).map((m) => `falta ${m}`),
  ...names.filter((n) => mustNot.some((r) => r.test(n))).map((n) => `não deveria ir: ${n}`),
];
if (problems.length) {
  console.error(`${file}:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`${file}: ${names.length} arquivos, conteúdo conferido`);
