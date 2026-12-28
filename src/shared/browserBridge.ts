/**
 * RPC boundary for an operator-issued Browser Bridge tab claim.
 *
 * The main process attaches a claim to one Built-in browser surface. This
 * allowlist deliberately omits workspace/terminal/file RPCs, raw CDP attach,
 * cookies, profile/session controls, tab lifecycle and local file upload.
 */
const ALLOWED: ReadonlySet<string> = new Set([
  'browser.tabs',
  'browser.bridge',
  'browser.navigate',
  'browser.goBack',
  'browser.screenshot',
  'browser.evaluate',
  'browser.console.get',
  'browser.frames.tree',
  'browser.frames.read',
  'browser.lifecycle.get',
  'browser.network.get',
  'browser.responseBody.get',
  'browser.type.humanlike',
  'browser.type.cdp',
  'browser.click.cdp',
  'browser.hover.cdp',
  'browser.drag.cdp',
  'browser.press.cdp',
  'browser.dialog.arm',
  'browser.resize',
  'browser.cdp.info',
  'browser.navigationPolicy.get',
  'browser.lease.acquire',
  'browser.lease.renew',
  'browser.lease.release',
  'browser.help.request',
  'browser.help.status',
  'browser.help.cancel',
  'browser.consent.request',
  'browser.consent.awaitDownload',
  'browser.consent.release',
  'browser.siteGuides.match',
]);

export function browserBridgeRpcRefusal(method: string, params: Record<string, unknown>, surfaceId: string): string | null {
  if (!surfaceId) return 'the Browser Bridge claim has no bound surface';
  if (!ALLOWED.has(method)) return 'this RPC is outside the Browser Bridge page-only permission';

  if (method === 'browser.tabs') {
    const action = typeof params.action === 'string' ? params.action : 'list';
    if (action === 'list' && params.surfaceId === undefined) return null;
    if (action === 'select' && params.surfaceId === surfaceId) return null;
    return 'Browser Bridge may list tabs or select only its shared tab; tab creation, close, borrow and return are denied';
  }
  if (method === 'browser.bridge') {
    return params.action === 'revoke' && params.surfaceId === surfaceId
      ? null
      : 'Browser Bridge may revoke only its own surface grant';
  }
  if (method === 'browser.cdp.info' || method === 'browser.navigationPolicy.get') return null;
  if (params.surfaceId !== undefined && params.surfaceId !== surfaceId) {
    return 'this MCP session may act only on the browser tab the user shared';
  }
  return null;
}
