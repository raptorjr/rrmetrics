# Browser regression testing

Run the existing CI workflow on development. It already includes actual React
component previews for continuous history, passkey authentication, Live/Virtual
review and Topstep CSV import. The notification preview extends this pattern;
no production service or database is needed.

The notification fixture bundles the real ChartNotificationList and nested
TimeframeQuickPicker/AppModal via the existing webpack config. It uses
in-memory synthetic rows and callback recording; the browser intercepts all
requests and rejects unknown routes. It checks desktop and phone-sized
viewports, market price precision, linked-price non-editability, timeframe
selection, exact edit callbacks, arm/disarm, Escape cancellation, deletion
during inline editing and reopening. It does not establish backend persistence,
chart dragging, monitor-settings navigation or real device/provider behavior.

Run locally from a clean checkout with existing dependencies installed:
```sh
npm install --prefix /tmp/rr-browser-test --no-audit --no-fund playwright@1.52.0
CHROMIUM_PATH="$(command -v google-chrome)" \
NODE_PATH=/tmp/rr-browser-test/node_modules \
RR_BROWSER_DIAGNOSTICS=/tmp/rr-notification-diagnostics \
node scripts/notification-preview.cjs
```

CI retains synthetic JSON results and, on failure, best-effort screenshot and
trace for one day. Inspect exact commit, job and artifact through GitHub.
Do not upload actual account data, browser authentication state or credentials:
RR Metrics is a public repository. No local runner registration or deployment
is required. Prefer hosted CI for browser tests without a server dependency.
Add targeted tests with reproducible bug fixes; do not substitute a fixture
assertion for full integration evidence. Shared environment and runner
instructions live in the shared development guide.
