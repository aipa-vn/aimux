/**
 * Per-connection Browser Bridge state.
 *
 * Kept separate from wmux-client so page/file tool modules can consult the
 * bridge without relying on the transport client implementation. The broker
 * slot lives on ConnectionScope; single-child mode keeps one module-local slot.
 */
import { getConnectionScope, scopeOrRefuse } from './connectionScope';

export interface BrowserBridgeContext {
  readonly workspaceId: string;
  readonly surfaceId: string;
  readonly previousWorkspaceToken?: string;
}

let singleChildContext: BrowserBridgeContext | undefined;

export function setBrowserBridgeContext(value: BrowserBridgeContext | undefined): void {
  const scope = scopeOrRefuse('the Browser Bridge target');
  if (scope) {
    scope.browserBridge = value;
    return;
  }
  singleChildContext = value;
}

export function getBrowserBridgeContext(): BrowserBridgeContext | undefined {
  const scope = scopeOrRefuse('the Browser Bridge target');
  return scope ? scope.browserBridge : singleChildContext;
}

/** Clear state during transport teardown, including the single-child slot. */
export function clearBrowserBridgeContext(): void {
  const scope = getConnectionScope();
  if (scope) scope.browserBridge = undefined;
  else singleChildContext = undefined;
}
