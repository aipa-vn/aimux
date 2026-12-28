import { getConnectionScope, scopeOrRefuse } from './connectionScope';
export interface BrowserBridgeContext { readonly workspaceId: string; readonly surfaceId: string; readonly previousWorkspaceToken?: string; }
let singleChildContext: BrowserBridgeContext | undefined;
export function setBrowserBridgeContext(context: BrowserBridgeContext | undefined): void {
  const scope = scopeOrRefuse('the Browser Bridge target');
  if (scope) scope.browserBridge = context; else singleChildContext = context;
}
export function getBrowserBridgeContext(): BrowserBridgeContext | undefined {
  const scope = scopeOrRefuse('the Browser Bridge target');
  return scope ? scope.browserBridge : singleChildContext;
}
export function clearBrowserBridgeContext(): void {
  const scope = getConnectionScope();
  if (scope) scope.browserBridge = undefined; else singleChildContext = undefined;
}
