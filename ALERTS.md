# CriblVision alerts

This file explains the alerts available in CriblVision and how they work.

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
  notification in the workspace — when it fires, schedule, where it notifies, enabled or
  disabled — and lets you disable and enable them, label them, and drill in. Click any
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
