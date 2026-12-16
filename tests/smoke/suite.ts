// Roda DENTRO do VS Code (Extension Development Host). Sem framework: lança erro se algo falhar.
import * as vscode from 'vscode';
import pkg from '../../package.json';

const EXT_ID = `${pkg.publisher}.${pkg.name}`;
const COMMANDS = ['branchflow.updateLocal', 'branchflow.sendPackage', 'branchflow.refresh', 'branchflow.openSettings'];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension(EXT_ID);
  assert(ext, `extensão ${EXT_ID} não encontrada`);
  await ext.activate();
  assert(ext.isActive, 'a extensão não ativou');

  const all = await vscode.commands.getCommands(true);
  for (const c of COMMANDS) assert(all.includes(c), `comando não registrado: ${c}`);

  assert((vscode.workspace.workspaceFolders ?? []).length === 1, 'o repositório de teste deveria estar aberto');

  // A view abre e os comandos principais rodam sem lançar erro.
  await vscode.commands.executeCommand('branchflow.panel.focus');
  await vscode.commands.executeCommand('branchflow.sendPackage');
  await vscode.commands.executeCommand('branchflow.updateLocal');
  await vscode.commands.executeCommand('branchflow.refresh');
}
