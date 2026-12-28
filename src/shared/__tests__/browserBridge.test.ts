import { describe, expect, it } from 'vitest';
import { browserBridgeRpcRefusal } from '../browserBridge';

describe('Browser Bridge RPC scope', () => {
  const surface = 'chrome-surface-1';

  it('allows browser actions that stay on the shared surface', () => {
    expect(browserBridgeRpcRefusal('browser.navigate', { url: 'https://example.com', surfaceId: surface }, surface)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.evaluate', { expression: 'document.title' }, surface)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'list' }, surface)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'select', surfaceId: surface }, surface)).toBeNull();
  });

  it('refuses sibling surfaces and operations that can create or close tabs', () => {
    expect(browserBridgeRpcRefusal('browser.navigate', { surfaceId: 'chrome-surface-2' }, surface)).toContain('different browser surface');
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'new' }, surface)).toContain('only allows listing');
    expect(browserBridgeRpcRefusal('browser.tabs', { action: 'close', surfaceId: surface }, surface)).toContain('only allows listing');
    expect(browserBridgeRpcRefusal('browser.open', { url: 'https://example.com' }, surface)).toContain('does not allow RPC');
  });

  it('allows a connected client to revoke only its own grant', () => {
    expect(browserBridgeRpcRefusal('browser.bridge', { action: 'revoke', surfaceId: surface }, surface)).toBeNull();
    expect(browserBridgeRpcRefusal('browser.bridge', { action: 'create', surfaceId: surface }, surface)).toContain('only revoke');
    expect(browserBridgeRpcRefusal('browser.bridge', { action: 'revoke', surfaceId: 'other' }, surface)).toContain('different browser surface');
  });
});
