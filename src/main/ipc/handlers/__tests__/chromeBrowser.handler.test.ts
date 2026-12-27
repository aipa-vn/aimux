import { describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { CHROME_BROWSER_IPC, registerChromeBrowserIpc } from '../chromeBrowser.handler';
import { UNTRUSTED_SENDER_ERROR } from '../browserPolicy.handler';

function setup(backend: 'builtin' | 'external' | 'chrome' = 'chrome') {
  const mainFrame = { id: 'main-frame' };
  const webContents = { mainFrame, isDestroyed: () => false };
  const win = { webContents, isDestroyed: () => false } as unknown as BrowserWindow;
  const handlers = new Map<string, (event: unknown, payload?: unknown) => Promise<unknown>>();
  const openTab = vi.fn(async (url: string, workspaceId?: string) => ({
    surfaceId: 'chrome-surface-1',
    targetId: 'target-1',
    url,
    workspaceId,
  }));
  const chrome = {
    forWorkspace: vi.fn(() => ({ openTab })),
    profileFor: vi.fn(() => 'default'),
    statusForWorkspace: vi.fn(async () => ({ profile: 'default', running: true, cdpPort: null, transport: 'pipe' })),
    stopProfile: vi.fn(async () => ({ ok: true, stopped: true })),
  };
  const validateNavigation = vi.fn(async (url: string) => ({
    valid: url.startsWith('http://localhost') || url.startsWith('https://'),
    reason: 'Navigation refused',
  }));
  registerChromeBrowserIpc({ handle: (ch: string, fn: never) => handlers.set(ch, fn) } as never, {
    getWindow: () => win,
    backend: () => backend,
    chrome: chrome as never,
    workspaceExists: (id) => id === 'ws-1',
    validateNavigation,
  });
  const trusted = { sender: webContents, senderFrame: mainFrame };
  const guest = { sender: { mainFrame: { id: 'guest' } }, senderFrame: { id: 'guest' } };
  const call = (channel: string, event: unknown, payload?: unknown) => handlers.get(channel)!(event, payload);
  return { call, trusted, guest, chrome, openTab, validateNavigation };
}

describe('dedicated Chrome browser IPC', () => {
  it('opens a validated URL in the workspace profile for the trusted main frame', async () => {
    const { call, trusted, openTab, chrome } = setup();
    await expect(call(CHROME_BROWSER_IPC.open, trusted, { url: 'http://localhost:4173/', workspaceId: 'ws-1' }))
      .resolves.toMatchObject({ ok: true, surfaceId: 'chrome-surface-1', url: 'http://localhost:4173/', workspaceId: 'ws-1' });
    expect(chrome.forWorkspace).toHaveBeenCalledWith('ws-1');
    expect(openTab).toHaveBeenCalledWith('http://localhost:4173/', 'ws-1');
  });

  it('refuses non-http URLs and refuses URLs denied by navigation policy', async () => {
    const { call, trusted, openTab } = setup();
    await expect(call(CHROME_BROWSER_IPC.open, trusted, { url: 'file:///C:/secret.txt' }))
      .resolves.toEqual({ ok: false, error: 'Navigation refused' });
    await expect(call(CHROME_BROWSER_IPC.open, trusted, { url: 'https://blocked.test/' }))
      .resolves.toEqual({ ok: false, error: 'Navigation refused' });
    expect(openTab).not.toHaveBeenCalled();
  });

  it('does not open Chrome when the Chrome backend is not selected', async () => {
    const { call, trusted, openTab } = setup('builtin');
    await expect(call(CHROME_BROWSER_IPC.open, trusted, { url: 'https://example.com/' }))
      .resolves.toEqual({ ok: false, error: 'Chrome backend is not selected' });
    expect(openTab).not.toHaveBeenCalled();
  });

  it('refuses guest frames and unknown workspace IDs', async () => {
    const { call, guest, trusted, openTab } = setup();
    await expect(call(CHROME_BROWSER_IPC.open, guest, { url: 'https://example.com/', workspaceId: 'ws-1' }))
      .resolves.toEqual({ ok: false, error: UNTRUSTED_SENDER_ERROR });
    await expect(call(CHROME_BROWSER_IPC.open, trusted, { url: 'https://example.com/', workspaceId: 'missing' }))
      .resolves.toEqual({ ok: false, error: 'invalid payload' });
    expect(openTab).not.toHaveBeenCalled();
  });

  it('reports status without creating a launcher and exposes a stop action', async () => {
    const { call, trusted, chrome } = setup();
    await expect(call(CHROME_BROWSER_IPC.status, trusted, { workspaceId: 'ws-1' }))
      .resolves.toMatchObject({ ok: true, running: true, transport: 'pipe' });
    await expect(call(CHROME_BROWSER_IPC.stop, trusted, { workspaceId: 'ws-1' }))
      .resolves.toEqual({ ok: true, stopped: true });
    expect(chrome.profileFor).toHaveBeenCalledWith('ws-1');
    expect(chrome.stopProfile).toHaveBeenCalledWith('default');
  });
});
