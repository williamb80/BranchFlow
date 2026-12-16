import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { BranchFlowController } from './controller';
import type { ToHost, ToWebview } from './protocol';

/** Hospeda o webview da barra lateral: HTML com CSP + nonce, só lê de `dist/`. */
export class PanelProvider implements vscode.WebviewViewProvider {
  static readonly viewType = 'branchflow.panel';
  private view?: vscode.WebviewView;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: BranchFlowController,
    private readonly onHostAction: (msg: ToHost) => boolean | Promise<boolean>,
  ) {
    controller.onState((state) => this.send({ type: 'state', state }));
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    view.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    view.webview.html = this.html(view.webview, dist);
    view.webview.onDidReceiveMessage(async (msg: ToHost) => {
      if (msg.type === 'ready') this.send({ type: 'state', state: this.controller.getState() });
      if (await this.onHostAction(msg)) return;
      await this.controller.handle(msg);
    });
    view.onDidChangeVisibility(() => {
      if (view.visible) void this.controller.handle({ type: 'refresh', auto: true });
    });
  }

  private send(m: ToWebview): void {
    void this.view?.webview.postMessage(m);
  }

  private html(webview: vscode.Webview, dist: vscode.Uri): string {
    const nonce = randomBytes(16).toString('base64');
    const uri = (...p: string[]): vscode.Uri => webview.asWebviewUri(vscode.Uri.joinPath(dist, ...p));
    const csp = [
      `default-src 'none'`,
      `style-src ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri('codicons', 'codicon.css')}">
<link rel="stylesheet" href="${uri('panel.css')}">
<title>BranchFlow</title></head>
<body><div id="root"></div><script nonce="${nonce}" src="${uri('panel.js')}"></script></body></html>`;
  }
}
