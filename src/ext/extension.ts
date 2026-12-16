import * as vscode from 'vscode';
import { BranchFlowController } from './controller';
import { PanelProvider } from './panelProvider';
import type { ToHost } from './protocol';
import { setGitPath } from '../core/git';
import { normalizeGitPath, normalizeSettings, type NormalizedSettings } from './settings';

let controller: BranchFlowController | undefined;

export function getController(): BranchFlowController | undefined {
  return controller;
}

function readSettings(): NormalizedSettings {
  // Respeita a configuração `git.path` do VS Code (git instalado fora do PATH).
  setGitPath(normalizeGitPath(vscode.workspace.getConfiguration('git').get('path')));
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
  readSettings(); // aplica git.path antes da primeira verificação do git
  const output = vscode.window.createOutputChannel('BranchFlow');
  controller = new BranchFlowController({
    folders: () => (vscode.workspace.workspaceFolders ?? []).map((f) => ({ path: f.uri.fsPath, name: f.name })),
    settings: readSettings,
    log: (line) => output.appendLine(`${new Date().toLocaleTimeString()} ${line}`),
  });

  const hostAction = async (msg: ToHost): Promise<boolean> => {
    switch (msg.type) {
      case 'openOutput':
        output.show(true);
        return true;
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'branchflow');
        return true;
      case 'openScm':
        await vscode.commands.executeCommand('workbench.view.scm');
        return true;
      case 'openFolder':
        await vscode.commands.executeCommand('workbench.action.files.openFolder');
        return true;
      case 'openGitDownload':
        await vscode.env.openExternal(vscode.Uri.parse('https://git-scm.com/downloads'));
        return true;
      case 'copyPath':
        await vscode.env.clipboard.writeText(msg.path);
        return true;
      case 'revealPath':
        await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(msg.path));
        return true;
      default:
        return false;
    }
  };

  const provider = new PanelProvider(context.extensionUri, controller, hostAction);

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
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('branchflow') || e.affectsConfiguration('git.path')) {
        readSettings();
        void controller?.handle({ type: 'refresh', auto: true });
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void controller?.handle({ type: 'refresh', auto: true })),
    vscode.window.registerWebviewViewProvider(PanelProvider.viewType, provider),
    vscode.commands.registerCommand('branchflow.openOutput', () => output.show(true)),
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
