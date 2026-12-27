# CriblVision

[![PR checks](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/pr-checks.yml/badge.svg?branch=main)](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/pr-checks.yml)
[![Release](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/release.yml/badge.svg)](https://github.com/Cribl-Community/cc-visicore-criblvision/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/Cribl-Community/cc-visicore-criblvision)](https://github.com/Cribl-Community/cc-visicore-criblvision/releases/latest)
[![License](https://img.shields.io/github/license/Cribl-Community/cc-visicore-criblvision)](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/LICENSE)

**Health monitoring for Cribl deployments.**

![CriblVision — Deployment Overview](https://raw.githubusercontent.com/Cribl-Community/cc-visicore-criblvision/main/docs/overview.svg)

A Cribl App Platform app that gives Stream administrators a single, real‑time view of
deployment health. Where the original [CriblVision Pack](https://packs.cribl.io/packs/cribl-criblvision-for-stream)
re‑implemented the same dashboards three times (Cribl Search / Splunk / Grafana), this
is one self‑contained web app that talks directly to the Cribl REST API — the dashboards
run no Search executions (Coverage and alert drill-ins run one only when you ask) and there is no external backend.

## Who should use it

Cribl Stream and Edge administrators who want one place to check deployment health:
traffic, Sources, Destinations, worker nodes and alerts, without building dashboards
or writing searches.

## Before you install

Use a Cribl.Cloud workspace with App Platform access. Monitoring pages read Cribl
Stream data, and Coverage validation and scheduled alerts use Cribl Search. Source and
Destination alerts use native Cribl Notifications.

## Install

CriblVision runs on the Cribl App Platform, which is part of Cribl.Cloud.

Install it from the Cribl Packs Dispensary, or grab the app archive from the
[latest release](https://github.com/Cribl-Community/cc-visicore-criblvision/releases/latest)
and in Cribl go to **Manage → App Platform → Add App → Import from File** to upload the
`.tgz`. **Import from URL** also works: paste the `.tgz` link copied from that release page.

Once installed and shared, the app runs on live data automatically — no configuration
needed. Alerts are opt-in: nothing is created in your workspace until you enable one.

## How to use

1. Open **CriblVision** from **App Platform** once an admin has installed and shared it.
2. Pick a worker group or Edge fleet and a time range at the top of the page.
3. Start on **Overview**. Open **Sources**, **Destinations** or **Worker Nodes**, and
   click a row for its details.
4. To get alerted, open **Alerts**, turn on an alert's switch, and choose who to notify.

## What you get

- **Overview:** See traffic in and out, data reduction, node health, a fleet map,
  and top Sources, Destinations, and Routes. It opens with the last saved results
  and updates them as live data arrives.
- **Throughput:** Compare byte and event rates, dropped events, and volume or
  reduction across worker groups.
- **Data WP Introspection:** Compare input and output by Source, Worker
  Process, or Destination, and view worker-process CPU.
- **Sizing Calculator:** Estimate needed worker processes from observed
  traffic, a selected node, and capacity per virtual CPU.
- **Log Analytics:** Filter internal log messages by severity, time, channel, and
  message text.
- **Commit Audit Log:** Review configuration commits, authors, changes over time,
  and file-by-file differences.
- **Persistent Queue Analytics:** Track active queues, their sizes, current
  backpressure, top Sources and Destinations, and queue logs.
- **Route/Pipeline Reductions:** Compare bytes and events in and out, then see
  reductions by route or pipeline.
- **Sources:** Review each Source's health, type, traffic, queue depth,
  backpressure, and related notifications or node details.
- **Routes:** Find routes that reported traffic in the selected window, flag
  silent routes, and open routing details.
- **Pipelines:** Review pipeline input and output, dropped counts, processing
  errors, and top droppers.
- **Destinations:** Review Destination health, output volume, dropped counts,
  queues, backpressure, and related node details.
- **Collectors:** Review scheduled and one-time collection jobs, run status,
  failed tasks, and task errors.
- **Worker Nodes:** Compare worker and Edge fleet health, CPU and memory trends,
  disk, worker processes, and version drift. Its **Coverage** tab checks an uploaded
  expected-host list against the hosts that report, with a breakdown by group, category,
  or both (missing hosts worst first, with live Leader deployed and connected counts
  per group) and a missing-host list you can filter, page, and download as CSV, in your
  file's own columns when you choose a file for that run. It also compares how many nodes
  were online in the time range with how many hosts sent data.
- **Alerts:** Enable ready-made alerts, view scheduled alerts, manage native Cribl
  notifications, and add notification targets.
- **Notifications:** Filter, search, and open recent system messages and fired
  alerts.
- **Data Value:** Compare ingested and delivered data, estimate savings, and track
  daily use against license limits.

Across pages, select a group and time range or refresh on demand. Choose 1h, 6h,
24h, or 7d; new users start at 1h. The app refreshes 30 seconds after activity
stops, while hidden tabs wait until visible again. Route Health always covers at
least two hours; Data Value uses billing days. Coverage uses the
selected time range, has its own group selection, and runs only when you ask.

### Check a week or a month of hosts

Searching raw events over many days can be slow and use a lot of compute. Instead,
let a scheduled search save each day's hosts, and have Coverage read the saved results.

1. In Cribl Search, save this query as `coverage_hosts_daily`. Use your own dataset:

   ```kusto
   dataset="your_dataset" | summarize by host
   ```

   Cribl Search returns [50,000 rows by default](https://docs.cribl.io/search/usage-groups/).
   With more hosts, a Search Admin can start the query with
   `set max_results_per_search=200000;`.

2. Set its time range to `-1d` through `now`, and
   [schedule it](https://docs.cribl.io/search/scheduled-searches/) once a day.
3. In the schedule's settings, set **Results Access** to **All Members** and
   **Keep last executions** to `30`. It keeps only 2 runs unless you change this.
4. In Coverage, use this as the validation query:

   ```kusto
   dataset="$vt_results" jobName="coverage_hosts_daily" execution > -6 | summarize by host
   ```

`execution > -6` reads the last 7 daily runs, to match a **7d** range. Use `> -29` for
the last 30 runs. History starts with the first run, so allow a week or a month
before you rely on the numbers. See
[saved results](https://docs.cribl.io/search/vt_results/).

Online comes from the Leader, which removes disconnected nodes. In each fleet's settings,
set [**Time to keep disconnected Nodes**](https://docs.cribl.io/edge/fleet-settings/)
longer than the time you want to check. Subfleets need their own setting. To find machines
that have been off for a month, enter `30` in **Not seen in (days)** under Missing hosts.

## Alerts

The alert catalog includes 23 ready-made alerts across five groups. Worker Nodes
has 7; Data Flow has 5; Sources & Destinations has 7; Persistent Queues has 2;
Collectors has 2. Alerts stay off until enabled, and Cribl evaluates scheduled
alerts even when the app is closed. See the
[full alert catalog](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/ALERTS.md);
each scheduled run uses Cribl Search credits.

## Permissions

### Reads

- Worker groups, Edge fleets, nodes, health, resource use, versions, and leader
  details.
- Stream metrics, Source and Destination settings, and collection job results.
- Internal logs, system notices, and configuration commit history.
- License use, existing scheduled alerts, notifications, and notification
  targets.
- Coverage reads expected-host lists and Search results on each run, plus node counts
  for selected groups.

### Changes

- The app saves preferences when you change the group, time range, stall threshold,
  cost estimate, alert email, or Coverage settings, and after each Coverage run.
- When you run Coverage with a new list, the app saves it as Search lookups and
  replaces the previous list.
- When you enable, edit, pause, or remove an alert, it creates, updates, or deletes
  its scheduled search or notification.
- When you create, edit, or delete a native notification, the app changes that
  notification.
- When you add or remove a webhook target, the app creates or deletes that target.
- When you test a target, the app creates a temporary scheduled search and removes
  it afterward.
- When you click Run search, the app starts a one-time Cribl Search run and shows
  its results.

## Known limitations

The per-node health bar on Sources and Destinations appears only for Edge fleets.
Stream worker nodes do not report health for each Source or Destination. Disabled
or stopped Sources and Destinations report no metrics and do not appear in their
lists. Log Analytics shows worker-group logs, not individual node logs or the
Leader's own log. Coverage keeps one expected-host list per workspace; each upload
replaces it for everyone, and the page shows who uploaded the current list and when.
Everyone who uses the app shares its Coverage settings.

## Release versions

| Version | Changes |
| --- | --- |
| 1.10 | The per-node health bar fits on narrower screens. Coverage tab: upload an expected-host list to see missing hosts and the most affected groups. |
| 1.9 | Faster loading on large deployments. Sources and Destinations show health per node, and split failing nodes into those still sending data and those sending none. Calmer auto-refresh. |
| 1.5 – 1.8 | Alert catalog with an on/off switch per alert, notification options, ServiceNow webhooks and target tests. Overview host map and node-log drill-ins. |
| 1.4 | Six dashboards ported from CriblVision for Splunk. |
| 1.1 – 1.3 | First releases: the core monitoring pages, native email alerts and saved preferences. Renamed CriblVision in 1.3. |

Full notes for each release are on the
[releases page](https://github.com/Cribl-Community/cc-visicore-criblvision/releases).

## Development

For setup commands, app design, and project structure, see
[docs/DEVELOPMENT.md](https://github.com/Cribl-Community/cc-visicore-criblvision/blob/main/docs/DEVELOPMENT.md).

## Author

VisiCore Tech - <CriblPacks@VisiCoreTech.com>

Built by Andrew Hendrix and Jacob Evans.

## More VisiCore [apps](https://marketplace.cribl.io/apps?query=VisiCore) and [packs](https://marketplace.cribl.io/?query=VisiCore)

- [Search Credit Usage](https://github.com/Cribl-Community/cc-visicore-search-credit-usage): see the credits and CPU time each Cribl Search job uses.
- [Lake Credit Usage](https://github.com/Cribl-Community/cc-visicore-lake-credit-usage): track estimated Cribl Lake credits for each dataset.
- [Deployment Timeline](https://github.com/Cribl-Community/cc-visicore-deploy-timeline): see commits and deploys across every Worker Group and Fleet.
- [Lookup Sync](https://github.com/Cribl-Community/cc-visicore-lookup-sync): copy lookup files from Cribl Search to Worker Groups and Fleets.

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
