# Browser Bridge

Browser Bridge lets an external local MCP session (for example, Codex started
outside a wmux pane) operate one tab that the user explicitly shares from the
wmux Built-in Browser panel.

## Use

1. In the Built-in Browser panel containing the desired tab, click **Share tab**.
   wmux copies a per-tab token to the clipboard and displays it for manual copy.
2. Paste the token into the Codex session and call `browser_bridge_connect`.
3. Use the normal `browser_*` tools. They are pinned to the shared tab.
   `browser_tabs` can list only that tab and select only that tab.
4. Call `browser_bridge_disconnect`, or click **Bridge on · Revoke** in wmux,
   when finished. Closing/removing the Browser panel also revokes the share.

## Scope and limits

- The main process issues a random bearer token bound to one workspace and one
  browser surface. It expires after one hour and can be revoked from either side.
- Only the wmux operator UI can mint a token. An MCP holder can revoke only the
  exact surface named by its token.
- While connected, all RPC calls from that MCP session are restricted to the
  browser page surface. Terminal, workspace, pane, files, profile/session
  management, tab creation/close, cookies, emulation, raw CDP attach and local
  file upload operations are refused.
- The raw CDP endpoint is never disclosed to the bridge caller. Browser
  automation uses the Built-in browser's scoped main-process RPC path.
- The first implementation supports the **Built-in** browser backend only.
  Private browser panels do not expose the Share tab control.
- The token is a bearer credential for local same-user software. Share it only
  with the intended MCP session and revoke it when the work is finished. This
  is a least-privilege boundary between approved local integrations, not a
  defence against hostile code already running as the same Windows user.
