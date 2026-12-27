# Chrome Walking Skeleton

> Implementation track for the first usable external Chrome runtime. This document is additive to `AIMUX_Network_Architecture_Implementation_Spec_v2.md`; it does not replace or waive its security requirements.

## Goal

Get the existing Chrome backend running as the default browser runtime for AIMUX, controlled by the existing CDP/Agent interfaces, before implementing the separate Browser Network Broker and WFP enforcement.

## Guardrails

- Keep Auto Update disabled (`AUTO_UPDATER_ENABLED = false`).
- Do not change `main` directly; work on `feature/chrome-walking-skeleton`.
- Keep `BrowserPanel` as Legacy/Dev until the external Chrome UX is complete. Do not delete it or silently fall back to Electron WebView in Guarded Mode.
- Make CDP debugging pipe the default. A DevTools TCP port is an explicit development/compatibility opt-in only; protected-profile policy remains fail-closed.
- Until Broker + WFP controls are implemented and verified, use only local test pages / controlled test endpoints. Do not describe this skeleton as network-isolated or v2-secure.
- No WFP, Windows Firewall, account, SID, or system networking changes on the user's host. Security-boundary tests run in a disposable Windows 11 VM.

## Walking Skeleton milestones

### WS0 — Baseline and branch
- [x] Create feature branch from `security/browser-only-egress`.
- [x] Confirm existing dedicated Chrome launcher, CDP pipe transport, relay, and lifecycle tests.
- [ ] Record baseline test results before broad changes.

### WS1 — External Chrome runtime
- [x] Make CDP pipe the default for all dedicated Chrome launches.
- [x] Keep explicit `WMUX_CHROME_TRANSPORT=port` opt-in for unprotected development/compatibility scenarios.
- [ ] Confirm Chrome/Edge executable discovery and dedicated persistent profile on Windows x64.
- [ ] Add/verify one command or UI action that starts the external browser and reports ready/error state.
- [ ] Verify clean shutdown, crash handling, and relaunch-on-next-demand.

### WS2 — Agent control
- [ ] Route the existing browser Agent/CDP APIs through the external Chrome instance.
- [ ] Verify DOM snapshot, accessibility tree, locator/action, and post-action verification.
- [ ] Keep Browser Broker off DOM/AX/CDP hot paths.
- [ ] Add an end-to-end local fixture test: open page, inspect DOM/AX, click/type, verify resulting state.

### WS3 — User experience
- [ ] Provide a minimal external-browser status/control surface (start, ready, stop, open URL).
- [ ] Preserve existing browser controls where possible; keep BrowserPanel explicitly Legacy/Dev.
- [ ] No WebView fallback when external/Guarded Mode is selected.

### WS4 — Windows x64 acceptance
- [ ] Build Windows x64 package.
- [ ] On Windows 11 x64, verify Chrome/Edge launch, profile persistence, CDP pipe, Agent actions, and clean restart.
- [ ] Capture logs and timings for startup, DOM/AX snapshot, action, and verification.
- [ ] Do not mark complete until tests and a real Windows x64 smoke test pass.

## Follow-on: complete v2 security architecture

After WS4, continue the original v2 sequence without dropping its controls:

1. M0 — source/runtime egress inventory and Windows 11 VM security spikes.
2. M1 — complete Chrome runtime + CDP/Agent acceptance and benchmark.
3. M2 — separate OS-authenticated Browser Network Broker and Chrome-only WFP pilot.
4. M3 — audit-only AIMUX workload egress inventory.
5. M4 — split/disable background egress paths.
6. M5 — WFP enforcement on a managed non-admin principal, with recovery/revoke/expiry.
7. M6 — explicitly scoped Git/CLI/tool egress.
8. M7 — LAN services (SMB/inbound) under explicit policy.
9. M8 — final security verification; optional driver only if user-mode WFP proves insufficient.

## Definition of Done

The Walking Skeleton is complete only when:
- External Chrome/Edge starts as a separate process with a dedicated persistent profile.
- CDP uses the pipe by default and the Agent can inspect and interact with a local test page.
- Browser startup, failure, shutdown, and relaunch are observable and tested.
- Windows x64 build and real Windows 11 x64 smoke test pass.
- Auto Update remains disabled.
- No claim is made that Browser egress is isolated until the Broker/WFP milestones are complete.
