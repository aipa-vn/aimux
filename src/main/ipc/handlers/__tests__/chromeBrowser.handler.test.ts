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
  const send = vi.fn(async () => ({ frameId: 'frame-1' }));
  const pageSession = vi.fn(async () => ({ send }));
  const closeSurface = vi.fn(async () => true);
  const chrome = {
    forWorkspace: vi.fn(() => ({ openTab })),
    profileFor: vi.fn(() => 'default'),
    statusForWorkspace: vi.fn(async () => ({ profile: 'default', running: true, cdpPort: null, transport: 'pipe' })),
    stopProfile: vi.fn(async () => ({ ok: true, stopped: true })),
    ownerOfSurface: vi.fn(() => ({ workspaceId: 'ws-1', profile: 'default', client: { pageSession, closeSurface } })),
  };
  const validateNavigation = vi.fn(async (url: string) => ({
    valid:
      url.startsWith('http://localhost') ||
      (url.startsWith('https://') && !url.startsWith('https://blocked.test/')),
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
  return { call, trusted, guest, chrome, openTab, validateNavigation, send, pageSession };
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

  it('navigates only a surface owned by the requested workspace through its CDP page session', async () => {
    const { call, trusted, chrome, pageSession, send } = setup();
    await expect(call(CHROME_BROWSER_IPC.navigate, trusted, {
      surfaceId: 'chrome-surface-1',
      url: 'https://example.com/next',
      workspaceId: 'ws-1',
    })).resolves.toEqual({ ok: true, surfaceId: 'chrome-surface-1', url: 'https://example.com/next' });
    expect(chrome.ownerOfSurface).toHaveBeenCalledWith('chrome-surface-1');
    expect(pageSession).toHaveBeenCalledWith('chrome-surface-1');
    expect(send).toHaveBeenCalledWith('Page.navigate', { url: 'https://example.com/next' });

    chrome.ownerOfSurface.mockReturnValueOnce({
      workspaceId: 'ws-other',
      profile: 'default',
      client: { pageSession },
    } as never);
    await expect(call(CHROME_BROWSER_IPC.navigate, trusted, {
      surfaceId: 'chrome-surface-1',
      url: 'https://example.com/forbidden',
      workspaceId: 'ws-1',
    })).resolves.toMatchObject({ ok: false });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('closes only a Chrome tab owned by the requested workspace', async () => {
    const { call, trusted, chrome } = setup();
    await expect(call(CHROME_BROWSER_IPC.close, trusted, {
      surfaceId: 'chrome-surface-1',
      workspaceId: 'ws-1',
    })).resolves.toEqual({ ok: true, closed: true });
    expect(chrome.ownerOfSurface).toHaveBeenCalledWith('chrome-surface-1');

    chrome.ownerOfSurface.mockReturnValueOnce({
      workspaceId: 'ws-other',
      profile: 'default',
      client: { closeSurface: vi.fn(async () => true) },
    } as never);
    await expect(call(CHROME_BROWSER_IPC.close, trusted, {
      surfaceId: 'chrome-surface-1',
      workspaceId: 'ws-1',
    })).resolves.toMatchObject({ ok: false });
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
