import * as vscode from 'vscode';
import { BranchFlowController } from './controller';
import { normalizeSettings, type NormalizedSettings } from './settings';

let controller: BranchFlowController | undefined;

export function getController(): BranchFlowController | undefined {
  return controller;
}

function readSettings(): NormalizedSettings {
  const c = vscode.workspace.getConfiguration('branchflow');
  return normalizeSettings({
    baseBranch: c.get('baseBranch'),
    remote: c.get('remote'),
    backupFolder: c.get('backupFolder'),
    backupsToKeep: c.get('backupsToKeep'),
    defaultMergeStrategy: c.get('defaultMergeStrategy'),
  });
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('BranchFlow');
  controller = new BranchFlowController({
    folders: () => (vscode.workspace.workspaceFolders ?? []).map((f) => ({ path: f.uri.fsPath, name: f.name })),
    settings: readSettings,
    log: (line) => output.appendLine(`${new Date().toLocaleTimeString()} ${line}`),
  });

  const show = async (operation: 'update' | 'package'): Promise<void> => {
    await controller!.handle({ type: 'switchOperation', operation });
    // A view da barra lateral é registrada na Task 8; até lá, focar é opcional.
    try {
      await vscode.commands.executeCommand('branchflow.panel.focus');
    } catch {
      /* view ainda não existe */
    }
  };

  context.subscriptions.push(
    output,
    vscode.commands.registerCommand('branchflow.updateLocal', () => show('update')),
    vscode.commands.registerCommand('branchflow.sendPackage', () => show('package')),
    vscode.commands.registerCommand('branchflow.refresh', () => controller!.handle({ type: 'refresh' })),
    vscode.commands.registerCommand('branchflow.openSettings', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', 'branchflow'),
    ),
  );
}

export function deactivate(): void {
  controller = undefined;
}
