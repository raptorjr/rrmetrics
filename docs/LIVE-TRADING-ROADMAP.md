# Live workspace roadmap

## Feasibility (first implementation)

Topstep REST preflight observed from the user's RR origin on 2026-12-02: loginKey and Account/search returned 204 with wildcard origin, POST and requested headers. Market negotiate returned 401, user negotiate 405; these are not WebSocket tests. [ProjectX real-time documentation](https://gateway.docs.projectx.com/docs/realtime/) documents direct WebSockets with skipNegotiation. The diagnostic client implements a bounded JSON SignalR handshake and read-only subscription probe, not a production reconnecting transport.

Run Live from a trusted HTTPS deployment or localhost through an SSH tunnel to the existing server port; e.g. ssh -N -L 127.0.0.1:8459:192.168.1.2:8459 root@192.168.1.2 then open http://localhost:8459/trades?tab=live. Only use if SSH is already available. No change to deployment configuration is implied. On ordinary insecure HTTP only an empty REST probe is allowed.

Enter Topstep username and API key from the TopstepX API settings page. The current local server is unauthenticated: do not add a route that reveals existing stored credentials or bearer tokens. Diagnostic inputs and token remain in browser memory during explicit tests; no persistent storage, no raw error text or payloads in the shareable report. All connections close on completion, cancellation or page navigation; market events are counted for up to 20 seconds. No events is inconclusive, especially outside trading hours. Browser developer network tools may still show credentials and token-bearing WebSocket URLs; do not share screenshots or raw network logs. Key is not scoped read-only by the provider merely because our client only invokes read methods. No new order-capable APIs. Existing journal imports unaffected.

## Later milestones (not implemented)

1. Verify actual REST and streaming from desktop and iPhone; clarify Topstep's current personal-device, authentication and market-data terms before enabling execution. Verify mobile suspend/reconnect and data freshness.
2. Build production-grade provider-neutral market-data adapter, historical/live chart stitching, reconnect/resubscription, stale data and time-zone handling; reuse TradeCanvas. Prefer supported SignalR library for production.
3. RR Paper Trading: live data, RR-only simulated orders, separate account/trade domain, shared workspace/risk/checklist/analytics, no broker orders. Verify fill semantics and session continuity.
4. Broker execution only after explicit approval and security/compliance review. Require secure authenticated application access, personal-device execution, broker-managed protection, verified account/position/order reconciliation, no blind retries, clear Practice/Combine/XFA distinction, independent execution locks and disconnect safeguards.
5. Mobile-optimized workspace/PWA using shared logic, no Windows companion unless direct browser architecture proves unsuitable.

Pending public distribution licensing and market-data rights; not validated by passing technical diagnostics.
