# Network Egress Guard — Audit and Implementation Design

**Status:** audit completed; enforcement implementation is not yet enabled.
**Target:** Windows 11 x64 first. Linux and macOS need platform-specific enforcement before they can claim equivalent guarantees.
**Safety invariant:** never change the machine-wide default outbound policy. Never add broad block rules for shared executables such as `node.exe`, `powershell.exe`, `git.exe`, `cmd.exe`, or `python.exe`.

## Executive summary

The repository already has substantial browser and inbound-firewall controls, but it does **not** currently provide a host-enforced, process-tree-wide outbound default-deny boundary for agent workloads.

The existing controls solve different problems:

- `src/shared/netFirewall.ts`, `src/shared/netFirewallScripts.ts`, and `src/main/net/firewallFix.ts` manage **inbound** access to the A2A, web, and LanLink listeners. The generated Windows rules use `-Direction Inbound`; they do not establish outbound default-deny.
- `src/main/browser-session/ProtectedProxy.ts` is an HTTP/CONNECT proxy used by protected Chrome profiles. It evaluates a host policy, records decisions, and cuts open tunnels after policy revocation. It is not a general OS egress boundary for agent processes.
- `src/main/browser-session/ChromeLauncher.ts` launches a separate Chrome/Edge process. Protected profiles receive proxy arguments that disable the common direct-network escape routes (loopback bypass, non-proxied WebRTC UDP, QUIC and DoH).
- The default browser backend remains `builtin`: embedded `<webview>` traffic belongs to the Electron process. It cannot be distinguished from ordinary `wmux.exe` traffic by a simple program-path firewall rule.
- Agent shells are launched through the native terminal PTY path (`src/shared/spawnPty.ts` → `src/shared/terminalPty.ts` → `core/wmux-term`). Agent CLIs and their descendants run as ordinary child processes under the signed-in user. `src/daemon/AgentProcessTracker.ts` can identify descendants for lifecycle/accounting, but that is not network enforcement.
- `PRIVACY.md` documents app-initiated update checks, optional usage polling, spell-check dictionary downloads, GitHub CLI PR-status lookups, user-started Git/agent CLIs, connectors/MCP servers, and browser traffic. These are distinct egress owners and must not be conflated.

**Conclusion:** adding outbound rules for executable paths alone would be unsafe and incomplete. Blocking shared images such as Node, PowerShell, Git, or Python would also affect unrelated applications launched by the same Windows user. It would still miss arbitrary child images. The design therefore must establish an OS-enforced identity for the whole AIMUX-managed process tree before claiming default-deny.

## 1. Egress inventory and trust boundaries

| Workload | Current execution boundary | Current network behavior | Guarded-mode target |
|---|---|---|---|
| Electron main / renderer | `wmux.exe` | App-owned HTTP(S), Electron services, embedded webview traffic | No direct egress except explicitly approved app services; built-in webview disabled |
| Embedded BrowserPanel | Electron `webview` in `wmux.exe` | Page requests share the parent executable identity | Disabled in Guarded Mode; no claim of isolation while enabled |
| Dedicated Chrome/Edge | Separate browser child process from `ChromeLauncher` | Internet access; protected profiles can use `ProtectedProxy` | Separate Browser sandbox identity with Internet capability; no agent credentials or shell access |
| Agent PTY shell and descendants | Native ConPTY process tree | Agent CLI, shell, Git, GitHub CLI, Node/Python, MCP servers can open their own sockets | Default deny; local IPC to broker only; network through explicit broker approval |
| MCP / connector / plugin subprocesses | Child processes or separately launched services | May connect to configured endpoints | Deny by default; brokered and approval-scoped |
| Git / GitHub CLI / SSH / remote / Tailscale | Shell child processes or external tools | May use HTTPS, SSH, tunnels, or remote services | Deny by default; per-operation approval, no blanket executable allow |
| Updater / usage / spell check / PR status | Main-owned or helper process | App-initiated requests with existing settings/conditions | No implicit egress in Guarded Mode; explicit operator action where supported |
| Localhost / named pipes / daemon RPC | Local IPC | Required for normal app operation and broker communication | Preserve only documented local IPC endpoints; do not open LAN listeners as a side effect |

This is a static source audit, not packet capture or a claim that every optional integration has been exercised at runtime.

## 2. Why a program-path firewall is not enough

Windows Defender Firewall supports outbound program rules, but a rule is matched against the executable image. AIMUX starts a shell, and that shell may start any executable. A rule for `wmux.exe` does not automatically cover `powershell.exe`, `node.exe`, `git.exe`, `ssh.exe`, or an arbitrary binary started by the agent.

Blocking those shared images globally is prohibited: it would affect the user's unrelated applications. Allowing those images globally would leave the agent tree unrestricted. A rule for only known agent CLI images would also be bypassable by a shell child or MCP server.

The current inbound firewall scripts are deliberately narrow and human-clicked. They must not be repurposed by changing the host's global outbound default to Block.

## 3. Required enforcement architecture

### 3.1 Agent workload identity

On Windows, the candidate enforcement primitive is a dedicated **AppContainer** identity for each Guarded Mode agent workload:

- Create or open a stable AppContainer profile for the workload.
- Launch the PTY root shell with `STARTUPINFOEX` and `PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES`.
- Do **not** grant `internetClient`, `internetClientServer`, or `privateNetworkClientServer` to agent containers.
- Ensure descendants inherit the same restricted token. The boundary must begin at the shell root, not be applied after an agent process is detected.
- Grant only the filesystem, registry, and named-pipe access that the selected workload requires. Missing or invalid sandbox setup must refuse the guarded launch; it must never silently fall back to an unsandboxed shell.
- Keep WSL workloads explicitly out of the Windows AppContainer claim until an equivalent WSL-side network boundary is implemented and tested.

AppContainer has material compatibility costs: CLI tools may need profile/config/cache access, filesystem ACL grants, named-pipe access, and brokered credentials. Those grants must be explicit and least-privilege. This is a native PTY-launcher change, not a TypeScript-only firewall patch.

### 3.2 Network broker

Agent containers receive no public/private network capability. A broker outside the container may perform a request only after validating:

- caller workload identity and lifetime;
- requested hostname, port, protocol, and operation;
- current approval scope (once / session / workspace, with expiry);
- DNS resolution and resolved-address policy, including loopback, private, link-local, multicast, and IPv6 cases;
- redirect and CONNECT tunnel destinations, revalidated on every hop;
- revocation, which closes existing tunnels as well as refusing new ones.

The broker must preserve localhost/IPC needed for AIMUX itself without granting arbitrary LAN access. Do not expose an unauthenticated proxy on `0.0.0.0`. A proxy environment variable alone is not enforcement: clients can ignore it or open raw sockets.

### 3.3 Browser isolation

- Guarded Mode must not use the embedded `builtin` webview backend, because its network traffic is owned by `wmux.exe`.
- Use the separate Chrome/Edge backend and launch it under a distinct Browser sandbox identity.
- Browser receives Internet capability; Agent does not.
- Keep CDP on the existing private pipe/relay path where available; do not expose a LAN-reachable debugging endpoint.
- Keep protected-profile host allowlists as a separate browser-content policy. They do not replace the OS boundary.
- If the Browser sandbox or its IPC/CDP setup cannot be established, Guarded Mode must refuse Browser startup rather than fall back to the embedded webview.

### 3.4 Approval, allowlist, and audit

The operator-facing network approval must be separate from browser page-action consent. It should display the requesting workload, destination hostname, resolved IPs, port, protocol, reason, and requested duration.

- Default decision: deny.
- “Allow once” expires after the operation or bounded connection lifetime.
- Persistent grants are scoped to a workload and workspace, not a global executable path.
- Deny and revocation close active broker tunnels.
- Audit records include timestamp, workload/session identity, requested hostname, resolved IP, port/protocol, decision, grant source, and outcome. Do not log credentials, headers, request bodies, or full URLs containing secrets.
- Unknown caller identity, malformed destinations, broker failure, or policy read failure is deny.

## 4. PowerShell firewall scripts and rollback contract

PowerShell scripts are an optional host-integration layer, not the primary process-tree enforcement mechanism.

- Scripts must be **preview-only by default**. Applying requires an explicit user action and UAC.
- Never change the machine's default outbound action.
- Never create a broad `Block` rule for shared executable paths or all programs.
- Use a unique product-owned rule group and stable rule IDs; only remove rules whose IDs/group and ownership metadata match this product.
- Snapshot the exact prior state of every rule the script will replace. Rollback restores that state; it must not delete unrelated user, Group Policy, MDM, or third-party rules.
- Fail before mutation if policy is managed, the firewall provider is unavailable, ownership cannot be established, or the planned rule scope is broader than the product-owned identity.
- The script must report what it changed and what it could not enforce. It must never say “AIMUX is isolated” based only on a program-path rule.

## 5. Delivery gates and tests

1. **Audit gate:** maintain the egress inventory above; add source-level tests that enumerate app-owned network features and child-process launch roots. Document every exception and its owner.
2. **Native enforcement gate:** implement the Windows AppContainer PTY launch path. Test no-network behavior for the shell and grandchildren (PowerShell, Node, Git, SSH, and an arbitrary child), while confirming local named-pipe RPC and workspace access still work. Verify the user's unrelated processes retain network access.
3. **Browser gate:** test Browser Internet access in its separate identity; prove Agent has no direct network; prove the embedded webview backend is refused in Guarded Mode; test CDP transport, downloads, DNS/private-address policy, and teardown.
4. **Broker/UI/scripts gate:** test deny-by-default, one-time and scoped approvals, expiry, revocation of live tunnels, audit redaction, malformed inputs, broker failure, PowerShell preview/apply/rollback, and preservation of unrelated firewall rules.

A release must not advertise “default deny” until gates 2–4 pass on a real Windows 11 x64 machine. Unit tests of generated scripts alone are not sufficient.

## References

- [Windows: Launch an AppContainer](https://learn.microsoft.com/en-us/windows/win32/secauthz/implementing-an-appcontainer)
- [Windows: AppContainer isolation](https://learn.microsoft.com/en-us/windows/desktop/secauthz/appcontainer-isolation)
- [Windows: Networking basics and AppContainer capabilities](https://learn.microsoft.com/en-us/windows/uwp/networking/networking-basics)
- [Windows: New-NetFirewallRule](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)
