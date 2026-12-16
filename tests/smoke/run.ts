// Baixa o VS Code (mínimo suportado e o mais recente), abre um repositório temporário e roda suite.ts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'branchflow-smoke-'));
  const git = (...a: string[]): void => void execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'smoke@example.com');
  git('config', 'user.name', 'Smoke');
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  git('add', '.');
  git('commit', '-q', '-m', 'inicial');
  return dir;
}

async function main(): Promise<void> {
  const root = resolve(__dirname, '..');
  const versions = process.env.SMOKE_VERSIONS?.split(',') ?? ['1.85.0', 'stable'];
  for (const version of versions) {
    const repo = makeRepo();
    console.log(`\n== VS Code ${version} ==`);
    await runTests({
      version,
      extensionDevelopmentPath: root,
      extensionTestsPath: resolve(__dirname, 'suite.js'),
      launchArgs: [repo, '--disable-extensions', '--disable-workspace-trust'],
    });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
