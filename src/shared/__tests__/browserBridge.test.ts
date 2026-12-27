import { describe, expect, it } from 'vitest';
import { browserBridgeRpcRefusal } from '../browserBridge';

describe('Browser Bridge RPC boundary', () => {
  const surfaceId = 'shared-surface';

  it('allows page operations and the scoped metadata handshake', () => {
    expect(browserBridgeRpcRefusal('browser.navigate', { url: 'https://example.com' }, surfaceId)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.cdp.info', {}, surfaceId)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'list' }, surfaceId)).toBeNull();
  });

  it('allows selecting only the shared tab', () => {
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'select', surfaceId }, surfaceId)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'select', surfaceId: 'other' }, surfaceId)).not.toBeNull();
  });

  it('rejects tab lifecycle, profile, cookie, CDP attach, upload and non-browser operations', () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ['browser.open', {}],
      ['browser.close', {}],
      ['browser.tabs', { action: 'new', url: 'https://example.com' }],
      ['browser.tabs', { action: 'close', surfaceId }],
      ['browser.cdp.grant', {}],
      ['browser.cookies', {}],
      ['browser.emulate', {}],
      ['browser.upload.cdp', { surfaceId }],
      ['workspace.list', {}],
      ['input.readScreen', {}],
    ];
    for (const [method, params] of cases) {
      expect(browserBridgeRpcRefusal(method, params, surfaceId), method).not.toBeNull();
    }
  });

  it('lets the token holder revoke only its own tab grant', () => {
    expect(browserBridgeRpcRefusal('browser.bridge', { action: 'revoke', surfaceId }, surfaceId)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.bridge', { action: 'create', surfaceId }, surfaceId)).not.toBeNull();
    expect(browserBridgeRpcRefusal('browser.bridge', { action: 'revoke', surfaceId: 'other' }, surfaceId)).not.toBeNull();
  });

  it('rejects any attempt to name another surface on a page RPC', () => {
    expect(browserBridgeRpcRefusal('browser.click.cdp', { surfaceId: 'other' }, surfaceId)).not.toBeNull();
  });
});
