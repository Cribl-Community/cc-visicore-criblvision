# CriblVision

[![PR checks](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/pr-checks.yml/badge.svg?branch=main)](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/pr-checks.yml)
[![Release](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/release.yml/badge.svg)](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/Cribl-Community/cc-visicore-criblvision)](https://github.com/Cribl-Community/cc-visicore-criblvision/releases/latest)
[![License](https://img.shields.io/github/license/Cribl-Community/cc-visicore-criblvision)](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/LICENSE)

**Health monitoring for Cribl deployments.**

![CriblVision — Deployment Overview](https://raw.githubusercontent.com/Cribl-Community/cc-visicore-criblvision/main/docs/overview.svg)

## Install

CriblVision runs on the Cribl App Platform, which is part of Cribl.Cloud.

Install it from the Cribl Packs Dispensary, or grab the app archive from the
[latest release](https://github.com/Cribl-Community/cc-visicore-criblvision/releases/latest)
and in Cribl go to **Manage → App Platform → Add App → Import from File** to upload the
`.tgz`. **Import from URL** also works: paste the `.tgz` link copied from that release page.

Once installed and shared, the app runs on live data automatically — no configuration
needed. Alerts are opt-in: nothing is created in your workspace until you enable one.

A Cribl App Platform app that gives Stream administrators a single, real‑time view of
deployment health. Where the original [CriblVision Pack](https://packs.cribl.io/packs/cribl-criblvision-for-stream)
re‑implemented the same dashboards three times (Cribl Search / Splunk / Grafana), this
is one self‑contained web app that talks directly to the Cribl REST API — the dashboards
run no Search executions and there is no external backend.

## Dashboards

| Page | What it shows |
|---|---|
| **Overview** | KPI tiles (data in/out, reduction, healthy nodes), a **host map** of Worker Groups and Edge Fleets — one hexagon per node, clustered by group, filled by health, CPU, memory, or disk, with each group's Source / Destination health underneath (a group of more than 48 nodes shows a healthy / down bar and hexagons for its first down nodes); click a group name to focus the whole app on it or a hexagon for that node's vitals — live throughput chart, Source/Destination health donuts, top sources / destinations / routes, and a searchable node table loaded one page at a time |
| **Throughput** | Bytes/events in‑out time series (toggle), dropped‑events trend, per‑group volume & reduction table |
| **Data WP Introspection** | Events and bytes in/out over time: input charts split by Source or Worker Process, output charts split by Destination, plus **CPU % by worker process**; use the selected node for the Worker Process split and CPU chart (Source filtering applies only to the Source split; searchable Source and Destination dropdowns) |
| **Sizing Calculator** | Estimates the **worker processes you need for the selected node** from observed throughput and a per-vCPU capacity you set (CPU type and speed) — total throughput, time spent at ≥ 90% CPU by worker process, and processes required by day |
| **Log Analytics** | Internal log lines by level over time, a level breakdown, the top channel / message pairs, and the raw events — filter by level or search text; click **Errors** or **Warnings** to narrow to that level |
| **Commit Audit Log** | Git-backed config history: commits over time, authors, and a searchable, filterable commit list with expandable file-by-file diffs |
| **Persistent Queue Analytics** | Engaged persistent queues, total queue size, what is backpressured right now, queue size for the top four Sources and top four Destinations over time, and the persistent-queue log lines |
| **Route/Pipeline Reductions** | **Routes**: bytes and events in/out, reduction by route, and I/O over time; **Pipelines**: event counts in/out, reduction by pipeline, and I/O over time (pipeline byte I/O is unavailable) |
| **Sources** | Every Source with live health, type, volume in, events, **persistent-queue depth, and backpressure state** — searchable, filterable by health, sortable, expandable to status detail + related error notifications + a deep link into Cribl Stream — plus a **health-by-worker-group** breakdown (groups with no connected nodes are flagged) and, in each row's drill-in, a **per-node health bar** (healthy, warning, failing with data still flowing, failing with no data, unknown) that names the failing nodes, plus the **node log lines** that say why it is unhealthy |
| **Routes** | **Route Health**: all routes that reported data in the window (at least the last 2 hours), with routes silent past a configurable stall threshold (default 1 hour) flagged as stalled — stalled-first sorting, silent-for durations, and a deep link to the group's routing table |
| **Pipelines** | Per-pipeline events in/out, **dropped counts, drop %, and processing errors**, with a Top Droppers panel — spot the pipeline silently eating your events |
| **Destinations** | Every Destination with health, volume out, **dropped** counts, **persistent-queue depth, and backpressure state** (engaged now / earlier in window) — expandable to status detail + related errors + a deep link into Cribl Stream — with the same **health-by-worker-group** breakdown, **per-node health bar** and **node log lines** as Sources |
| **Collectors** | Scheduled and ad hoc collection job runs across groups — state, **failed-task counts**, cron schedules for scheduled runs, events/bytes collected, filterable to failures and in-flight runs, **expandable to the actual task errors** (message + stack trace) |
| **Worker Nodes** | The same **host map** for nodes, then a worker & edge fleet health matrix — **CPU & memory trend sparklines per node**, disk, worker processes, last heartbeat, leader vitals, a **Config & Version Drift** panel (committed config version, mixed-version and behind-leader detection per group), and a searchable, paginated Worker & Edge Nodes table |
| **Alerts** | **Alerting** — an **Alert Catalog** of 23 ready-made P1 / P2 / P3 alerts (worker not reporting, no data ingested, unhealthy sources / destinations, blocked outputs, persistent-queue depth, high disk / memory and more) you enable with one click and deliver to any configured notification target, including Cribl system notifications, email, and webhooks; a status view of every scheduled-search alert in the workspace; plus native Cribl Notifications (destination unhealthy / backpressure / PQ usage; source no-data / volume thresholds / PQ usage). Cribl evaluates everything server-side, so alerts fire even with the dashboard closed — see [Alerts](#alerts) |
| **Notifications** | System errors / warnings / info (failed source inits, zero-volume routes) and fired alerts, titled by the alert and showing its priority when set — last 7 days by default, filterable, searchable, expandable to full detail |
| **Data Value** | Ingest vs delivery ROI: reduction %, estimated savings at your $/GB, monthly/annual projections, daily trend, and **License Headroom** — daily ingest trended against the licensed quota with a days‑to‑quota projection |

A global **group** selector (all groups / any stream group / edge fleet), a **time‑range**
selector (1h · 6h · 24h · 7d; new users start on 1h), and auto‑refresh (30 seconds after the page goes idle; a hidden tab waits until it's shown again) apply across every page
(Data Value always shows its billing days; Route Health looks back at least 2 hours).
Summary tiles are clickable wherever a page can break the number down — for example
**Unhealthy** or **Backpressured** on Destinations, **Failed** on Collectors, **Stalled
Routes**, **Errors** on Notifications — and the Overview tiles open the page behind them.
Source and Destination health and Destination **Dropped** counts (events dropped in the selected
time range) come from Cribl's metrics, so the pages never read every group's config; an expanded row
reads its own group's config once for its status details. Sources and Destinations that are disabled
or not running report no metrics, so they aren't listed.
Selections (group, range, stall threshold, $/GB rate, alert email recipient) persist in
the app's scoped KV store (localStorage in demo mode).

## Alerts

CriblVision sets alerts up through the Cribl REST API and Cribl itself evaluates and
delivers them. The app never routes, copies, or indexes your event data anywhere — it
creates no datasets, pipelines, routes, or destinations.

**Alert Catalog.** 23 alerts ship with the app. None is active until you enable it, and
no recipient is shipped. Clicking the alert's status switch opens a popup
with the same options Cribl Search gives a scheduled search's notification: the priority,
how far back it looks and how often it runs (presets or a cron expression), when it fires
(a result-count comparison or a custom expression), where it goes (any configured
notification target — the in-product **system notification**, **email**, a **webhook**,
or any mix), the email's To / Cc / Bcc and subject, whether to include the search
results and as what (inline table, CSV, or JSON), and the message body.
**Add webhook target** creates a webhook notification target in Cribl without leaving
the page, shaped for **ServiceNow** out of the box: an incident per fired alert via the
Table API (alert name → short description, message and results → description,
P1 / P2 / P3 → urgency and impact 1 / 2 / 3), or an event via Event Management
(P1 / P2 / P3 → severity 1 / 2 / 3, search id as the message key for correlation), or any
other HTTPS URL. Credentials are stored on the target in Cribl; the Leader does the
posting, never the app. Every target has a **Test** button (and the webhook form a
**Create & test**): it sends one real test notification through that target via a one-off
scheduled search that Cribl's scheduler picks up within seconds — a test takes about 15–20
seconds, most of it the search run — and reports whether the target accepted it, then
removes the search. Webhook targets can be deleted from the same list (two clicks). The search is pinned to
a three-minute window, so even an interrupted test can never keep firing, and leftovers
are removed the next time the page loads.

| Category | Alerts (default priority) |
|---|---|
| Worker Nodes | Cribl Worker Node Not Reporting to Leader (P1) · Cribl Worker Node Status Unhealthy (P1) · Cribl Worker High Disk Utilization (P2) · Cribl Worker High Memory Utilization (P2) · Worker Count Dropped (P2) · Cribl Worker High Heap Memory (P3) · Uneven Worker Load (P3) |
| Data Flow | Cribl - No Data Ingested - Volume Drop - GB (P1) · Cribl - No Events Ingested - EPS Drop (P1) · Route Zero-Volume Catch-All 24h vs prior 24h (P2) · High Event Ingest Rate (P3) · High Event Output Rate (P3) |
| Sources & Destinations | Source Health Unhealthy (P1) · Destination Health Unhealthy (P1) · Destination Blocked (P1) · Destination Backpressure (P2) · Destination Dropped Events (P2) · Source Processing Errors (P2) · Source Failed Requests (P2) |
| Persistent Queues | Persistent Queue Nearly Full (P1) · Persistent Queue Buffering (P2) |
| Collectors | Collector Task Errors (P3) · Collector Jobs Stalled (P3) |

- **How an alert runs.** Enabling one makes two API calls: it creates a scheduled search
  in Cribl Search and attaches a notification to it. On each run Cribl reads a built-in
  dataset — `cribl_metrics`, the internal metrics Cribl.Cloud keeps about its own Worker
  Groups, or `cribl_internal_logs`, the Leader's own log (used to spot nodes that keep
  reconnecting) — and notifies you with the matching rows. Only Cribl's own health data
  is read, never your events, and no extra data source has to be set up.
- **Any worker group.** The queries group by `worker_group` and are tied to no group of
  yours, so Cribl-managed and hybrid groups are covered alike. The one group left out is
  `default_search`: Cribl Search's own workers come and go with search load, which would
  otherwise read as a node going down.
- **Priorities.** The P1 / P2 / P3 label lives on the alert itself: the saved search is
  named `P1 - …`, and the notification and email subject start with `[P1]`, so the
  priority is visible in Cribl Search, in the notification, and in the inbox. Change it
  from the Alerts page at any time — including on alerts you created outside the app.
- **Scheduled Search Alerts.** The same page lists every scheduled search with a
  notification in the workspace — trigger, schedule, where it notifies, active or
  turned off — and lets you turn them off and on, label them, and drill in. Click any
  row (here or in the catalog) to see the search behind the alert, **Run search** to see
  the rows it returns right now, and edit the query, look-back, schedule, and every
  notification option in place. The status switch is the on/off control: in the
  catalog it enables an alert or removes it again (keeping your edits for next time),
  and in the list below it pauses or resumes the schedule.
- **Make it yours.** Edits to an alert's query, look-back, or schedule are kept when you
  enable it, and **Reset to default** brings the shipped version back. **Clone** creates
  a separate alert under your own name that you can change freely; alerts the app
  created can be removed from the same page.
- **Source & Destination Alerts.** Native Cribl Notifications, evaluated by the Leader
  with no search at all.

Scheduled searches use Cribl Search credits each time they run; the schedule of an
enabled alert can be changed in Cribl Search. System notifications appear in Cribl's
notification list (and on the app's Notifications page); email is delivered through the
`system_email` notification target that Cribl.Cloud provides.

## How it works

The app runs sandboxed inside Cribl and uses the platform fetch proxy — it never handles
auth tokens. All access is declared in `config/policies.yml`; monitoring calls are
read‑only, Alerts manages notification and scheduled-search resources, and the app also
writes preferences to its app-scoped KV store:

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
- `POST /m/default_search/search/jobs`, `GET …/jobs/:id` and `…/results` — the one-off **Run search** in an
  alert's drill-in
- `GET /w/:wid/system/logs/*` — what a node logged about one Source / Destination (the "why" in its drill-in)
- `GET /system/logs/search` — each worker group's internal log, for Log Analytics and Persistent Queue Analytics
- `GET /version`, `/version/show` — git-backed config commits, for the Commit Audit Log
- `GET /system/messages` — system notifications (errors / warnings / info)
- `GET /system/info`, `/system/licenses/usage`, `/system/licenses` — leader vitals, daily usage & quota
- `GET|PUT /kvstore/vision/prefs` — read/save UI preferences in the app‑scoped KV store

At most ten calls through the shared API limiter run at once; debounced preference KV writes bypass it. After a `429`,
new limited calls wait for `Retry-After` (5 seconds by default if missing or invalid, capped at 300 seconds), and the
failed call retries up to three times.

When `window.CRIBL_API_URL` is absent (including `npm run dev`), the app uses `public/fixtures.json` and `src/api/demo/`
and shows a **DEMO DATA** badge. Demo alert and target changes are stored locally, target tests send no notification,
and Run search does not execute.

## Develop

```bash
npm install
npm run dev        # standalone dev server with demo fixtures
npm run build      # type-check + production build
npm run preview    # serve the production build locally
npm run lint       # oxlint
npm run package    # build + create the installable app archive (bumps version)
```

Install the resulting archive from **Cribl → Manage → App Platform**. Once installed,
`window.CRIBL_API_URL` is present and the app switches to live data automatically.

Every pull request runs `npm run lint`, `npm run build` and, when a test script exists,
`npm test` ([PR checks](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/.github/workflows/pr-checks.yml)).

## Structure

```
src/
  main.tsx    entry; App.tsx (routes), App.css (styles)
  assets/     logo.png
  api/        client.ts (live + fixture data layer), health.ts (Source / Destination health),
              nodes.ts (node counts and pages), limiter.ts (call limit + 429 back-off), types.ts
  api/demo/   demo data per topic (series, flows, alerts, jobs, logs, commits, health)
  state/      AppContext.tsx (group / range / refresh)
  hooks/      useAsync.ts (polling fetch), useNodePage.ts (paged node tables)
  lib/        format.ts, metrics.ts, routeHealth.ts, prefs.ts, alertCatalog.ts, fleet.ts,
              targetTest.ts, webhookTargets.ts
  components/ Layout, ui primitives, icons, FleetMap (host map, per-group health, node panel),
              NodeHealthBar, NodePicker, charts/ (TimeSeriesChart, HealthDonut, Sparkline)
  pages/      Overview, Throughput, DataWpIntrospection, SizingCalculator, LogAnalytics,
              CommitAuditLog, PersistentQueueAnalytics, RoutePipelineReductions,
              Sources + Destinations (IOPage), RouteHealth, Pipelines, Jobs,
              Alerts (SearchAlerts = alert catalog), Nodes, Notifications, DataValue
config/       policies.yml (declared API access), proxies.yml
```

## Author

VisiCore Tech - <CriblPacks@VisiCoreTech.com>

Built by Andrew Hendrix and Jacob Evans.

## Support

### Community Built

This app is provided as a community contribution by VisiCore Tech and is supported on a best-effort basis. It does not
carry an official support commitment from Cribl.

## Contributing to the App

To report an issue, request an enhancement, or contribute, please open an issue or pull request in the
[GitHub repository](https://github.com/Cribl-Community/cc-visicore-criblvision), or connect with **VisiCore Tech** on
[Cribl Community Slack](https://cribl-community.slack.com) or at <CriblPacks@VisiCoreTech.com>.

## License

This app is licensed under the [Apache License 2.0](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/LICENSE).
