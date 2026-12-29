# Developing CriblVision

This file is for people who build or change the app.

## How it works

The app runs sandboxed inside Cribl and uses the platform fetch proxy — it never handles
auth tokens. All access is declared in `config/policies.yml`; monitoring calls are
read‑only, Coverage writes expected-host Search lookups, Alerts manages notification
and scheduled-search resources, and the app writes preferences to its app-scoped KV store:

- `POST /system/metrics/query` — throughput / dropped / route / pipeline / persistent‑queue / backpressure metrics,
  plus Source and Destination health
- `GET /master/groups` — group inventory (incl. committed config versions and node counts)
- `GET /master/workers`, `/master/summary/workers` — nodes, always as a count or one bounded page (never the whole list), so the app costs about the same on 50 nodes or 50,000
- `GET /w/:wid/system/metrics` — per‑node CPU / memory and throughput (sparklines, host map, node panel), plus per‑worker-process CPU% for Data WP Introspection
- `GET /m/:gid/system/inputs|outputs` — per-group Source/Destination config for the alert picker and expanded rows;
  health roll-ups come from `POST /system/metrics/query`
- `GET /m/:gid/jobs` — collection and scheduled job runs (states, cron); `GET /m/:gid/jobs/:id/errors` —
  failed-task details
- `GET|POST /notification-targets` — list/create targets; `DELETE /notification-targets/:id` — remove a target
- `GET|POST /m/:gid/notifications`; `PATCH|DELETE /m/:gid/notifications/:id` — native Cribl Notifications used
  by Alerts
- `GET|POST /m/default_search/search/saved`; `PATCH|DELETE /m/default_search/search/saved/:id`;
  `POST /m/default_search/search/saved/:id/notifications`;
  `PATCH /m/default_search/search/saved/:id/notifications/:notificationId` — list/create/edit/delete scheduled alerts
  and attach/update their notifications
- `POST /m/default_search/search/jobs`, `GET …/jobs/:id` and `…/results` — Coverage validation (including
  `.cancel query "<id>"` via `POST …/jobs` on cancel) and the one-off **Run search** in an alert's drill-in
- `GET /m/default_search/system/lookups` — existing expected-host lookup chunks
- `PUT /m/default_search/system/lookups?filename=…` — upload a CSV lookup file
- `POST /m/default_search/system/lookups`, `PATCH /m/default_search/system/lookups/:id`,
  `DELETE /m/default_search/system/lookups/:id` — create, update, and remove lookup chunks
- `GET /w/:wid/system/logs/*` — what a node logged about one Source / Destination (the "why" in its drill-in)
- `GET /system/logs/search` — each worker group's internal log, for Log Analytics and Persistent Queue Analytics
- `GET /version`, `/version/show` — git-backed config commits, for the Commit Audit Log
- `GET /system/messages` — system notifications (errors / warnings / info)
- `GET /system/info`, `/system/licenses/usage`, `/system/licenses` — leader vitals, daily usage & quota
- `GET|PUT /kvstore/vision/prefs` — read/save UI preferences in the app‑scoped KV store, shared by everyone who uses the app
- `GET|PUT /kvstore/vision/overview` — the last Overview results, shared by everyone who can see the same groups and shown while live data loads

At most ten calls through the shared API limiter run at once; debounced preference writes and Overview snapshot calls bypass it. After a `429`,
new limited calls wait for `Retry-After` (5 seconds by default if missing or invalid, capped at 300 seconds), and the
failed call retries up to three times.

When `window.CRIBL_API_URL` is absent (including `npm run dev`), the app uses `public/fixtures.json` and `src/api/demo/`
and shows a **DEMO DATA** badge. Demo alert and target changes are stored locally, target tests send no notification,
and neither Coverage validation nor Run search executes.

## Develop

```bash
npm install
npm run dev        # standalone dev server with demo fixtures
npm run build      # type-check + production build
npm test           # unit tests
npm run preview    # serve the production build locally
npm run lint       # oxlint
npm run package    # build + create the installable app archive (bumps version)
```

A pull request that changes the version also adds that version to `CHANGELOG.md`. The rules
are under **Release Notes** in
[AGENTS.md](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/AGENTS.md).

Install the resulting archive from **Cribl → Manage → App Platform**. Once installed,
`window.CRIBL_API_URL` is present and the app switches to live data automatically.

Every pull request runs `npm run lint`, `npm run build`, `npm test` and `npm run test:pages`
([PR checks](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/.github/workflows/pr-checks.yml)).

`tests/pages/` holds one approved picture of each page, taken with the demo data. The check
fails when a page looks different. If you meant to change it, download `page-screenshots`
from the failed check, copy each `<page>-actual.png` over `tests/pages/<page>.png`, and
commit it. The pull request then shows the old and new pictures side by side.

## Structure

```
src/
  main.tsx    entry; App.tsx (routes), App.css (styles)
  assets/     logo.png
  api/        client.ts (live + fixture data layer), health.ts (Source / Destination health),
              nodes.ts (node counts and pages), coverage.ts, limiter.ts (call limit + 429 back-off), types.ts
  api/demo/   demo data per topic (series, flows, alerts, jobs, logs, commits, health, coverage)
  state/      AppContext.ts (group / range / refresh), AppProvider.tsx (loads and saves them)
  hooks/      useAsync.ts (polling fetch), useNodePage.ts (paged node tables)
  lib/        format.ts, metrics.ts, routeHealth.ts, prefs.ts, overviewSnapshot.ts, alertCatalog.ts, fleet.ts,
              coverage.ts, coverage.test.ts, targetTest.ts, webhookTargets.ts
  components/ Layout, ui primitives, icons, FleetMap (host map, per-group health, node panel),
              NodeHealthBar, NodePicker, charts/ (TimeSeriesChart, HealthDonut, Sparkline)
  pages/      Overview, Throughput, DataWpIntrospection, SizingCalculator, LogAnalytics,
              CommitAuditLog, PersistentQueueAnalytics, RoutePipelineReductions,
              Sources + Destinations (IOPage), RouteHealth, Pipelines, Jobs,
              Alerts (SearchAlerts = alert catalog), Nodes, Coverage, Notifications, DataValue
config/       policies.yml (declared API access), proxies.yml
```
