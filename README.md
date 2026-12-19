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

The full alert catalog, and how alerts work, is in [ALERTS.md](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/ALERTS.md).

## Development

For setup commands, app design, and project structure, see
[DEVELOPMENT.md](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/DEVELOPMENT.md).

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
