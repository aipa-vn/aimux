# Managed Chrome Browser Bridge

Browser Bridge lets an MCP agent control one Managed Chrome tab that the user explicitly shares from a WMUX browser pane.

## Share a tab

1. Open the Managed Chrome pane in WMUX and navigate to the tab you want the agent to use.
2. Select **Share tab with AI**.
3. WMUX creates a one-hour, single-surface grant and copies its bearer token to the clipboard. The token remains visible in the pane so it can be copied manually.
4. Paste the token into the agent and ask it to call `browser_bridge_connect` with that token.

The MCP connection is then pinned to that workspace and stable browser surface. Existing browser tools (snapshot, click, type, navigate, screenshot, and so on) operate on the shared tab. Creating or closing tabs, opening another browser surface, and unrelated RPC methods are refused.

## Disconnect and revoke

- Use **Revoke share** in the Managed Chrome pane to revoke the grant immediately.
- The agent can call `browser_bridge_disconnect`; this disconnects its Playwright session and revokes the grant.
- Closing the pane or stopping Managed Chrome revokes the grant.
- Closing the MCP transport revokes the grant and disconnects the relay.
- Grants expire after one hour. Re-sharing the same surface replaces its previous grant.

## Security model

- The token is a bearer secret. Share it only with the intended agent and do not post it in public logs or issues.
- The token is minted by the main process and is bound to the workspace and exact stable surface ID.
- Main validates the claim on every RPC. The MCP connection stores its Browser Bridge scope per connection.
- The CDP relay is constrained to the one granted page target and the browser bootstrap methods needed by Playwright. It does not expose the raw CDP port, WebSocket endpoint, or pipe handle to the MCP client.
- Relay sockets are closed on revocation, connection teardown, or grant expiry.
- This path uses Managed Chrome's CDP pipe transport. It does not use the Built-in Browser's webContents bridge.

## Current limitation

The Share control shares the Managed Chrome tab opened and tracked by the current WMUX pane. A manually opened, unregistered Edge tab is not adopted by this feature. Use the WMUX pane to open the tab before sharing it.
