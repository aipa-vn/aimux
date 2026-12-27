import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron';
import type { BrowserBackend } from '../../../shared/browserBackend';
import type { ChromeLauncherRegistry } from '../../browser-session/ChromeLauncher';
import { isTrustedMainFrameSender, UNTRUSTED_SENDER_ERROR } from './browserPolicy.handler';
import { wrapHandler } from '../wrapHandler';

export const CHROME_BROWSER_IPC = {
  open: 'browser:chrome:open',
  status: 'browser:chrome:status',
  stop: 'browser:chrome:stop',
  navigate: 'browser:chrome:navigate',
  close: 'browser:chrome:close',
} as const;

type ChromeRegistryApi = Pick<
  ChromeLauncherRegistry,
  'forWorkspace' | 'profileFor' | 'statusForWorkspace' | 'stopProfile' | 'ownerOfSurface'
>;

export interface ChromeBrowserIpcDeps {
  getWindow: () => BrowserWindow | null;
  backend: () => BrowserBackend;
  chrome: ChromeRegistryApi;
  workspaceExists: (workspaceId: string) => boolean;
  validateNavigation: (url: string) => Promise<{ valid: boolean; reason?: string }>;
}

function payloadWorkspace(payload: unknown): string | undefined | null {
  const raw = (payload as { workspaceId?: unknown } | null)?.workspaceId;
  if (raw === undefined || raw === null || raw === '') return undefined;
  return typeof raw === 'string' ? raw : null;
}

/** User-owned controls for the dedicated Chrome backend. Only the trusted main
 *  frame can open tabs or stop an owned profile; page content and agents use
 *  the separate scoped Browser RPC/Playwright path. */
export function registerChromeBrowserIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  deps: ChromeBrowserIpcDeps,
): void {
  const trusted = (event: IpcMainInvokeEvent) => isTrustedMainFrameSender(event, deps.getWindow);
  const checkedWorkspace = (payload: unknown): string | undefined | null => {
    const workspaceId = payloadWorkspace(payload);
    if (workspaceId === null) return null;
    if (workspaceId !== undefined && !deps.workspaceExists(workspaceId)) return null;
    return workspaceId;
  };

  ipcMain.handle(
    CHROME_BROWSER_IPC.open,
    wrapHandler(CHROME_BROWSER_IPC.open, async (event: IpcMainInvokeEvent, payload: unknown) => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER_ERROR };
      if (deps.backend() !== 'chrome') return { ok: false, error: 'Chrome backend is not selected' };
      const p = (payload ?? {}) as Record<string, unknown>;
      const url = typeof p.url === 'string' ? p.url.trim() : '';
      const workspaceId = checkedWorkspace(payload);
      if (!url || url.length > 8192 || workspaceId === null) return { ok: false, error: 'invalid payload' };
      const verdict = await deps.validateNavigation(url);
      if (!verdict.valid) return { ok: false, error: verdict.reason ?? 'Navigation refused by browser policy' };
      const opened = await deps.chrome.forWorkspace(workspaceId).openTab(url, workspaceId);
      return { ok: true, ...opened };
    }),
  );

  ipcMain.handle(
    CHROME_BROWSER_IPC.navigate,
    wrapHandler(CHROME_BROWSER_IPC.navigate, async (event: IpcMainInvokeEvent, payload: unknown) => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER_ERROR };
      if (deps.backend() !== 'chrome') return { ok: false, error: 'Chrome backend is not selected' };
      const p = (payload ?? {}) as Record<string, unknown>;
      const surfaceId = typeof p.surfaceId === 'string' ? p.surfaceId : '';
      const url = typeof p.url === 'string' ? p.url.trim() : '';
      const workspaceId = checkedWorkspace(payload);
      if (!surfaceId || !url || url.length > 8192 || workspaceId === null || workspaceId === undefined) {
        return { ok: false, error: 'invalid payload' };
      }
      const verdict = await deps.validateNavigation(url);
      if (!verdict.valid) return { ok: false, error: verdict.reason ?? 'Navigation refused by browser policy' };
      const owner = deps.chrome.ownerOfSurface(surfaceId);
      if (!owner || owner.workspaceId !== workspaceId || !owner.client.pageSession) {
        return { ok: false, error: 'Chrome tab is not owned by this workspace or cannot be controlled' };
      }
      const page = await owner.client.pageSession(surfaceId);
      await page.send('Page.navigate', { url });
      return { ok: true, surfaceId, url };
    }),
  );

  ipcMain.handle(
    CHROME_BROWSER_IPC.close,
    wrapHandler(CHROME_BROWSER_IPC.close, async (event: IpcMainInvokeEvent, payload: unknown) => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER_ERROR };
      const p = (payload ?? {}) as Record<string, unknown>;
      const surfaceId = typeof p.surfaceId === 'string' ? p.surfaceId : '';
      const workspaceId = checkedWorkspace(payload);
      if (!surfaceId || !workspaceId) return { ok: false, error: 'invalid payload' };
      const owner = deps.chrome.ownerOfSurface(surfaceId);
      if (!owner || owner.workspaceId !== workspaceId) {
        return { ok: false, error: 'Chrome tab is not owned by this workspace' };
      }
      return { ok: true, closed: await owner.client.closeSurface(surfaceId) };
    }),
  );

  ipcMain.handle(
    CHROME_BROWSER_IPC.status,
    wrapHandler(CHROME_BROWSER_IPC.status, async (event: IpcMainInvokeEvent, payload: unknown) => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER_ERROR };
      const workspaceId = checkedWorkspace(payload);
      if (workspaceId === null) return { ok: false, error: 'invalid workspace' };
      return { ok: true, ...(await deps.chrome.statusForWorkspace(workspaceId)) };
    }),
  );

  ipcMain.handle(
    CHROME_BROWSER_IPC.stop,
    wrapHandler(CHROME_BROWSER_IPC.stop, async (event: IpcMainInvokeEvent, payload: unknown) => {
      if (!trusted(event)) return { ok: false, error: UNTRUSTED_SENDER_ERROR };
      const workspaceId = checkedWorkspace(payload);
      if (workspaceId === null) return { ok: false, error: 'invalid workspace' };
      const profile = deps.chrome.profileFor(workspaceId);
      return deps.chrome.stopProfile(profile);
    }),
  );
}
