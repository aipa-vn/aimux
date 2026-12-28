import { getConnectionScope, scopeOrRefuse } from './connectionScope';
export interface BrowserBridgeContext { readonly workspaceId: string; readonly surfaceId: string; readonly previousWorkspaceToken?: string; }
let singleChildContext: BrowserBridgeContext | undefined;
let disconnectHandler: ((context: BrowserBridgeContext) => void) | undefined;

export function setBrowserBridgeDisconnectHandler(handler: ((context: BrowserBridgeContext) => void) | undefined): void {
  disconnectHandler = handler;
}
export function setBrowserBridgeContext(context: BrowserBridgeContext | undefined): void {
  const scope = scopeOrRefuse('the Browser Bridge target');
  if (scope) scope.browserBridge = context; else singleChildContext = context;
}
export function getBrowserBridgeContext(): BrowserBridgeContext | undefined {
  const scope = scopeOrRefuse('the Browser Bridge target');
  return scope ? scope.browserBridge : singleChildContext;
}
export function clearBrowserBridgeContext(notify = true): void {
  const scope = getConnectionScope();
  const context = scope ? scope.browserBridge : singleChildContext;
  if (scope) scope.browserBridge = undefined; else singleChildContext = undefined;
  if (notify && context) {
    try { disconnectHandler?.(context); } catch { /* transport teardown is best-effort */ }
  }
}
