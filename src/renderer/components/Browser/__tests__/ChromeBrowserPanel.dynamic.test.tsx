// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import ChromeBrowserPanel from '../ChromeBrowserPanel';
import { PRIVATE_BROWSER_PARTITION } from '../../../../shared/privateBrowser';
import { BROWSER_NAVIGATE_EVENT } from '../../../utils/browserPane';

const act = React.act;
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let chromeApi: {
  openTab: ReturnType<typeof vi.fn>;
  navigate: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  closeTab: ReturnType<typeof vi.fn>;
};

function mount(partition = 'persist:wmux-default', onClose = () => undefined): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(React.createElement(ChromeBrowserPanel, {
      surfaceId: 'pane-surface-1',
      workspaceId: 'workspace-1',
      initialUrl: 'http://localhost:4173/',
      partition,
      onClose,
    }));
  });
}

async function flushEffects(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  chromeApi = {
    openTab: vi.fn(async (url: string) => ({ ok: true, surfaceId: 'chrome-tab-1', url })),
    navigate: vi.fn(async (surfaceId: string, url: string) => ({ ok: true, surfaceId, url })),
    status: vi.fn(async () => ({ ok: true, profile: 'default', running: true, transport: 'pipe' })),
    stop: vi.fn(async () => ({ ok: true, stopped: true })),
    closeTab: vi.fn(async (surfaceId: string) => ({ ok: true, closed: true, surfaceId })),
  };
  (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
    browser: { chrome: chromeApi },
    rpc: { invoke: vi.fn(async (_method: string, _params: Record<string, unknown>) => ({ ok: true, token: 'wmux-browser-bridge:test-token' })) },
  };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { electronAPI?: unknown }).electronAPI;
  vi.restoreAllMocks();
});

describe('ChromeBrowserPanel — native Chrome surface', () => {
  it('opens a separate Chrome tab and never mounts an Electron webview', async () => {
    mount();
    await flushEffects();

    expect(chromeApi.openTab).toHaveBeenCalledWith('http://localhost:4173/', 'workspace-1');
    expect(chromeApi.status).toHaveBeenCalledWith('workspace-1');
    expect(container.querySelector('webview')).toBeNull();
    expect(container.querySelector('[data-managed-chrome-panel]')).not.toBeNull();
    expect(container.querySelector('[data-chrome-runtime-status]')?.textContent).toContain('Running');
  });

  it('shares the current Managed Chrome tab and exposes a copyable bearer token', async () => {
    mount();
    await flushEffects();
    const share = container.querySelector<HTMLButtonElement>('[data-chrome-share]');
    expect(share).not.toBeNull();
    await act(async () => {
      share?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    const api = (window as unknown as { electronAPI: { rpc: { invoke: ReturnType<typeof vi.fn> } } }).electronAPI;
    expect(api.rpc.invoke).toHaveBeenCalledWith('browser.bridge', {
      action: 'create',
      workspaceId: 'workspace-1',
      surfaceId: 'chrome-tab-1',
    });
    expect(container.querySelector<HTMLInputElement>('[aria-label="Browser Bridge token"]')?.value).toBe('wmux-browser-bridge:test-token');
    expect(container.querySelector('[data-chrome-revoke-share]')).not.toBeNull();
  });

  it('revokes the shared tab grant from the same surface even if the active tab changed', async () => {
    mount();
    await flushEffects();
    const share = container.querySelector<HTMLButtonElement>('[data-chrome-share]');
    await act(async () => {
      share?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    const revoke = container.querySelector<HTMLButtonElement>('[data-chrome-revoke-share]');
    expect(revoke).not.toBeNull();
    await act(async () => {
      revoke?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    const api = (window as unknown as { electronAPI: { rpc: { invoke: ReturnType<typeof vi.fn> } } }).electronAPI;
    expect(api.rpc.invoke).toHaveBeenLastCalledWith('browser.bridge', {
      action: 'revoke',
      workspaceId: 'workspace-1',
      surfaceId: 'chrome-tab-1',
    });
    expect(container.querySelector('[data-chrome-revoke-share]')).toBeNull();
  });

  it('routes pane navigation through the owned CDP tab instead of creating a second one', async () => {
    mount();
    await flushEffects();

    await act(async () => {
      document.dispatchEvent(new CustomEvent(BROWSER_NAVIGATE_EVENT, {
        detail: { surfaceId: 'pane-surface-1', url: 'http://localhost:4173/next' },
      }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(chromeApi.openTab).toHaveBeenCalledTimes(1);
    expect(chromeApi.navigate).toHaveBeenCalledWith('chrome-tab-1', 'http://localhost:4173/next', 'workspace-1');
    expect(container.querySelector('webview')).toBeNull();
  });

  it('refuses private partitions instead of falling back to WebView', async () => {
    mount(PRIVATE_BROWSER_PARTITION);
    await flushEffects();

    expect(chromeApi.openTab).not.toHaveBeenCalled();
    expect(container.querySelector('webview')).toBeNull();
    expect(container.textContent).toContain('Private browser tabs are not supported');
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('closes the workspace-owned Chrome tab when the browser pane closes', async () => {
    const onClose = vi.fn();
    mount('persist:wmux-default', onClose);
    await flushEffects();

    const close = container.querySelector<HTMLButtonElement>('[data-chrome-close]');
    expect(close).not.toBeNull();
    await act(async () => {
      close?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(chromeApi.closeTab).toHaveBeenCalledWith('chrome-tab-1', 'workspace-1');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops only the managed profile from the control surface', async () => {
    mount();
    await flushEffects();
    const stop = container.querySelector<HTMLButtonElement>('[data-chrome-stop]');
    expect(stop).not.toBeNull();

    await act(async () => {
      stop?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(chromeApi.stop).toHaveBeenCalledWith('workspace-1');
  });
});
