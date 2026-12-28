import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  BROWSER_NAVIGATE_EVENT,
  isSafeBrowserUrl,
  type BrowserNavigateDetail,
} from '../../utils/browserPane';
import { isPrivateBrowserPartition } from '../../../shared/privateBrowser';
import { useStore } from '../../stores';

interface ChromeBrowserPanelProps {
  surfaceId: string;
  workspaceId: string;
  initialUrl: string;
  partition: string;
  onClose: () => void;
}

type ChromeStatus = {
  ok: boolean;
  profile?: string;
  running?: boolean;
  cdpPort?: number | null;
  liveAttach?: boolean;
  transport?: string;
  error?: string;
};

function normalizeInput(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(localhost|127\.0\.0\.1)(:\d+)?([/?#].*)?$/i.test(candidate)) {
      candidate = `http://${candidate}`;
    } else if (/^[\w-]+(\.[\w-]+)+([\/?#].*)?$/.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      candidate = `https://www.google.com/search?q=${encodeURIComponent(candidate)}`;
    }
  }
  return isSafeBrowserUrl(candidate) ? candidate : null;
}

/** The Chrome backend's pane surface. It intentionally renders no <webview>:
 *  the real browser is a separate native Chrome/Edge window controlled over
 *  the existing CDP backend. */
export default function ChromeBrowserPanel({
  surfaceId,
  workspaceId,
  initialUrl,
  partition,
  onClose,
}: ChromeBrowserPanelProps) {
  const api = window.electronAPI?.browser?.chrome;
  const updateBrowserUrl = useStore((s) => s.updateBrowserUrl);
  const [url, setUrl] = useState(initialUrl);
  const [status, setStatus] = useState<ChromeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bridgeToken, setBridgeToken] = useState<string | null>(null);
  const [bridgeSurfaceId, setBridgeSurfaceId] = useState<string | null>(null);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const chromeSurfaceId = useRef<string | null>(null);
  const autoOpened = useRef(false);
  const isPrivate = isPrivateBrowserPartition(partition);

  const refreshStatus = useCallback(async () => {
    if (!api) {
      setStatus(null);
      return;
    }
    try {
      setStatus(await api.status(workspaceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [api, workspaceId]);

  const openOrNavigate = useCallback(async (target: string, newTab = false) => {
    if (isPrivate) {
      setError('Private browser tabs are not supported by the Chrome backend. Switch to Built-in to use a private tab.');
      return;
    }
    if (!isSafeBrowserUrl(target)) {
      setError('Only HTTP and HTTPS URLs are supported.');
      return;
    }
    if (!api) {
      setError('Managed Chrome is available only in the desktop app.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const existing = chromeSurfaceId.current;
      if (existing && !newTab && !status?.liveAttach) {
        const result = await api.navigate(existing, target, workspaceId);
        if (!result.ok) {
          chromeSurfaceId.current = null;
          setError(result.error ?? 'Could not navigate the current Chrome tab. Open a new tab to recover.');
          await refreshStatus();
          return;
        }
      } else {
        const result = await api.openTab(target, workspaceId);
        if (!result.ok || !result.surfaceId) {
          setError(result.error ?? 'Chrome did not return an opened tab.');
          return;
        }
        chromeSurfaceId.current = result.surfaceId;
      }
      setUrl(target);
      updateBrowserUrl(surfaceId, target);
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [api, isPrivate, refreshStatus, status?.liveAttach, updateBrowserUrl, workspaceId, surfaceId]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (isPrivate || autoOpened.current) return;
    autoOpened.current = true;
    void openOrNavigate(initialUrl);
  }, [initialUrl, isPrivate, openOrNavigate]);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      const detail = (event as CustomEvent<BrowserNavigateDetail>).detail;
      if (!detail || detail.surfaceId !== surfaceId) return;
      void openOrNavigate(detail.url);
    };
    document.addEventListener(BROWSER_NAVIGATE_EVENT, onNavigate);
    return () => document.removeEventListener(BROWSER_NAVIGATE_EVENT, onNavigate);
  }, [openOrNavigate, surfaceId]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const target = normalizeInput(url);
    if (!target) {
      setError('Enter a valid HTTP or HTTPS URL.');
      return;
    }
    void openOrNavigate(target);
  };

  const close = async () => {
    const surfaceIdToClose = chromeSurfaceId.current;
    try {
      if (bridgeSurfaceId && bridgeToken) {
        await window.electronAPI.rpc.invoke('browser.bridge', { action: 'revoke', workspaceId, surfaceId: bridgeSurfaceId });
        setBridgeToken(null);
        setBridgeSurfaceId(null);
      }
      if (api && surfaceIdToClose) await api.closeTab(surfaceIdToClose, workspaceId);
    } catch {
      // Closing the pane must remain possible even if Chrome has already exited.
    } finally {
      chromeSurfaceId.current = null;
      onClose();
    }
  };

  const shareCurrentTab = async () => {
    const sharedSurfaceId = chromeSurfaceId.current;
    if (!sharedSurfaceId) {
      setError('Open a Managed Chrome tab in this pane before sharing it.');
      return;
    }
    setBridgeBusy(true);
    setError(null);
    try {
      const result = await window.electronAPI.rpc.invoke('browser.bridge', {
        action: 'create',
        workspaceId,
        surfaceId: sharedSurfaceId,
      }) as { ok?: boolean; token?: string; error?: string };
      if (!result?.ok || !result.token) throw new Error(result?.error ?? 'Could not share this Managed Chrome tab.');
      setBridgeToken(result.token);
      setBridgeSurfaceId(sharedSurfaceId);
      try { await navigator.clipboard.writeText(result.token); } catch { /* token remains visible for manual copy */ }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBridgeBusy(false);
    }
  };

  const revokeSharedTab = async () => {
    const sharedSurfaceId = bridgeSurfaceId;
    if (!sharedSurfaceId) { setBridgeToken(null); setBridgeSurfaceId(null); return; }
    setBridgeBusy(true);
    setError(null);
    try {
      const result = await window.electronAPI.rpc.invoke('browser.bridge', {
        action: 'revoke',
        workspaceId,
        surfaceId: sharedSurfaceId,
      }) as { ok?: boolean; error?: string };
      if (result?.ok === false) throw new Error(result.error ?? 'Could not revoke the Browser Bridge grant.');
      setBridgeToken(null);
      setBridgeSurfaceId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBridgeBusy(false);
    }
  };

  const stop = async () => {
    if (!api || !status?.running || status.liveAttach) return;
    setBusy(true);
    setError(null);
    try {
      if (bridgeToken && bridgeSurfaceId) {
        await window.electronAPI.rpc.invoke('browser.bridge', { action: 'revoke', workspaceId, surfaceId: bridgeSurfaceId });
        setBridgeToken(null);
        setBridgeSurfaceId(null);
      }
      const result = await api.stop(workspaceId);
      if (!result.ok) {
        setError(result.error ?? 'Chrome could not be stopped.');
      } else {
        chromeSurfaceId.current = null;
      }
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = status?.liveAttach
    ? (status.running ? 'Live Chrome reachable' : 'Live Chrome not reachable')
    : status?.running
      ? `Running · ${status.transport ?? 'CDP'}`
      : 'Stopped';

  return (
    <div
      data-managed-chrome-panel
      className="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-5"
      style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-main)' }}
    >
      <div className="flex w-full max-w-xl flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold">Managed Chrome</div>
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Runs in a separate native browser window. This pane does not embed a WebView.
            </div>
          </div>
          <span
            data-chrome-runtime-status
            className="shrink-0 rounded-md px-2 py-1 text-xs"
            style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-sub)' }}
          >
            {statusLabel}
          </span>
        </div>

        {isPrivate ? (
          <div role="alert" className="rounded-md p-3 text-xs" style={{ backgroundColor: 'var(--bg-surface)' }}>
            Private browser tabs are not supported by the Chrome backend. Switch to Built-in to use a private tab.
          </div>
        ) : (
          <form onSubmit={submit} className="flex min-w-0 gap-2">
            <input
              aria-label="Chrome URL"
              data-chrome-url
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-md px-3 py-2 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)', border: '1px solid var(--border)' }}
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md px-3 py-2 text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--bg-base)' }}
            >
              Go
            </button>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-chrome-open
            disabled={busy || isPrivate}
            onClick={() => void openOrNavigate(normalizeInput(url) ?? initialUrl, true)}
            className="rounded-md border px-3 py-1.5 text-xs disabled:opacity-50"
            style={{ borderColor: 'var(--border)', color: 'var(--text-main)' }}
          >
            Open in new Chrome tab
          </button>
          <button
            type="button"
            data-chrome-share
            disabled={busy || bridgeBusy || !chromeSurfaceId.current}
            onClick={() => void shareCurrentTab()}
            className="rounded-md border px-3 py-1.5 text-xs disabled:opacity-50"
            style={{ borderColor: 'var(--border)', color: 'var(--text-main)' }}
          >
            Share tab with AI
          </button>
          {bridgeToken && (
            <>
              <input
                aria-label="Browser Bridge token"
                readOnly
                value={bridgeToken}
                onFocus={(event) => event.currentTarget.select()}
                className="min-w-0 flex-1 rounded-md px-2 py-1 text-xs"
                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)', border: '1px solid var(--border)' }}
              />
              <button
                type="button"
                data-chrome-revoke-share
                disabled={bridgeBusy}
                onClick={() => void revokeSharedTab()}
                className="rounded-md border px-3 py-1.5 text-xs disabled:opacity-50"
                style={{ borderColor: 'var(--border)', color: 'var(--text-main)' }}
              >
                Revoke share
              </button>
            </>
          )}
          <button
            type="button"
            data-chrome-refresh-status
            disabled={busy}
            onClick={() => void refreshStatus()}
            className="rounded-md border px-3 py-1.5 text-xs disabled:opacity-50"
            style={{ borderColor: 'var(--border)', color: 'var(--text-main)' }}
          >
            Refresh status
          </button>
          <button
            type="button"
            data-chrome-stop
            disabled={busy || !status?.running || status.liveAttach}
            onClick={() => void stop()}
            className="rounded-md border px-3 py-1.5 text-xs disabled:opacity-50"
            style={{ borderColor: 'var(--border)', color: 'var(--text-main)' }}
            title={status?.liveAttach ? 'AIMUX does not terminate the user-owned Chrome process.' : undefined}
          >
            Stop managed Chrome
          </button>
          <button
            type="button"
            data-chrome-close
            onClick={() => void close()}
            className="ml-auto rounded-md border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text-main)' }}
          >
            Close pane
          </button>
        </div>
        {error && (
          <div role="alert" data-chrome-error className="rounded-md p-2 text-xs" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-sub)' }}>
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
