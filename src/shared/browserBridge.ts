export const BROWSER_SURFACE_CLAIM_PREFIX = 'wmux-browser-bridge:';

const BROWSER_BRIDGE_METHODS: ReadonlySet<string> = new Set([
  'browser.bridge', 'browser.tabs', 'browser.cdp.info', 'browser.navigationPolicy.get',
  'browser.navigate', 'browser.goBack', 'browser.screenshot', 'browser.evaluate',
  'browser.console.get', 'browser.frames.tree', 'browser.frames.read', 'browser.lifecycle.get',
  'browser.network.get', 'browser.responseBody.get', 'browser.type.humanlike', 'browser.type.cdp',
  'browser.click.cdp', 'browser.hover.cdp', 'browser.drag.cdp', 'browser.press.cdp',
  'browser.dialog.arm', 'browser.resize', 'browser.lease.acquire', 'browser.lease.renew',
  'browser.lease.release', 'browser.help.request', 'browser.help.status', 'browser.help.cancel',
  'browser.consent.request', 'browser.consent.awaitDownload', 'browser.consent.release',
  'browser.siteGuides.match',
]);

/** Refuse RPCs that would escape the surface explicitly shared by the user. */
export function browserBridgeRpcRefusal(method: string, params: Record<string, unknown>, surfaceId: string): string | null {
  if (!BROWSER_BRIDGE_METHODS.has(method)) return `Browser Bridge does not allow RPC method ${method}.`;
  if (params.surfaceId !== undefined && params.surfaceId !== surfaceId) return 'Browser Bridge is bound to a different browser surface.';
  if (method === 'browser.tabs') {
    const action = typeof params.action === 'string' ? params.action : 'list';
    if (action !== 'list' && action !== 'select') return 'Browser Bridge only allows listing or selecting its shared tab.';
    if (action === 'select' && params.surfaceId !== surfaceId) return 'Browser Bridge cannot select a different browser tab.';
  }
  if (method === 'browser.bridge' && (params.action !== 'revoke' || params.surfaceId !== surfaceId)) {
    return 'A connected Browser Bridge may only revoke its own tab grant.';
  }
  return null;
}
