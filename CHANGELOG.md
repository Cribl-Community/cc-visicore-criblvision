# Release Notes

## Version 1.11.0 - 2026-12-31

- Coverage shows the results of its last run as tiles as soon as you open it.
- A thin moving bar shows when new numbers are loading. The old ones stay on screen, even if a load fails.
- When something can't load, the page says what happened and what to do next.
- Corrected numbers: full disks, cancelled jobs, nodes that run a different version than the Leader, enabled alerts, and log counts that stopped too early.
- The Route/Pipeline Reductions table follows the route you pick.
- The group and time menus turn gray on pages that don't use them.
- Every page has the same look, with text that's easier to read in dark and light. Nothing depends on color alone.
- Each page, status and setting has one name everywhere in the app.
- Rows, headings and pop-ups work with the keyboard.
- Backend: fixed issues, dependency updates and release process improvements.

## Version 1.10.8 - 2026-12-27

- The page blurs while Coverage runs, so it's clear you need to wait or cancel.
- A search that takes too long now stops, instead of running on in the background.

## Version 1.10.7 - 2026-12-27

- Coverage can show only the missing hosts that haven't been seen for a number of days you choose.
- The menu scrolls in short windows.
- Times like "5 minutes ago" stay current while a page is open.
- Backend: fixed issues and dependency updates.

## Version 1.10.6 - 2026-12-24

- Coverage shows its progress while it runs.
- Backend: dependency updates.

## Version 1.10.5 - 2026-12-23

- Coverage shows how many online nodes sent data.

## Version 1.10.4 - 2026-12-23

- Overview opens with your last results while new ones load, and shows how old they are.
- Backend: fixed issues.

## Version 1.10.3 - 2026-12-23

- New Coverage page: upload a list of the hosts you expect, and see which ones are missing.
- Download the missing hosts as a CSV file.
- The app no longer asks for access it doesn't use.
- Backend: release process improvements.

## Version 1.10.2 - 2026-12-19

- The node health bar in an opened Source or Destination fits narrow windows.
- Backend: optimizations.

## Version 1.9.3 - 2026-12-19

- An opened Source or Destination shows which failing nodes still send data and which send none.
- Backend: release process improvements.

## Version 1.9.2 - 2026-12-11

- Backend: release process improvements.

## Version 1.9.1 - 2026-12-10

- Large fleets no longer freeze the browser.
- Overview and Worker Nodes list nodes one page at a time, with a search box.
- Data WP Introspection and Sizing Calculator have a searchable node list.
- Backend: fixed issues and release process improvements.

## Version 1.9.0 - 2026-12-10

- Pages load faster on large deployments.
- An opened Source or Destination shows how many nodes are healthy, warning or failing.
- Automatic refresh waits until the page has finished loading, and pauses while the tab is hidden.
- New users start with the last hour. Routes always looks back at least two hours, so it can still spot a route that went quiet.
- Alerts from the catalog leave out Cribl Search's own group.
- Backend: optimizations and release process improvements.

## Version 1.8.6 - 2026-10-08

- Alerts can go to ServiceNow, webhooks, Cribl messages, and your existing Slack, PagerDuty or Amazon SNS targets.
- Alert emails can have Cc and Bcc addresses, your own text, and the search results attached.
- Send a test to check that an alert's target works.
- Turn each alert in the catalog on or off without losing its settings.

## Version 1.5.1 - 2026-10-06

- Commit Audit Log can show every commit it loaded.
- The app has a new logo.

## Version 1.5.0 - 2026-10-05

- Overview and Worker Nodes show a map of every node, colored by health, CPU, memory or disk.
- New alert catalog: ready-made alerts you can turn on, change, copy and test.
- An opened Source or Destination shows what its nodes logged in the last hour.
- Sources and Destinations show health for each group.
- Notifications shows which alerts fired and their priority.

## Version 1.4.2 - 2026-09-27

- Backend: release process improvements.

## Version 1.4.1 - 2026-09-01

- Backend: release process improvements.

## Version 1.4.0 - 2026-08-19

- New Data WP Introspection page: data in and out by Source and worker process, and the CPU each process uses.
- New Sizing Calculator page: how many worker processes you need.
- New Log Analytics page: Cribl's own errors and warnings over time.
- New Commit Audit Log page: who changed what, and when.
- New Persistent Queue Analytics page: queue size, pressure and related logs.
- New Route/Pipeline Reductions page: how much each route and pipeline shrinks your data.

## Version 1.3.1 - 2026-08-19

- The app's listing shows that it covers Cribl Stream and Cribl Edge.

## Version 1.3.0 - 2026-07-29

- The app is now called CriblVision.

## Version 1.2.3 - 2026-07-28

- Backend: release process improvements.

## Version 1.2.2 - 2026-07-13

- Backend: release process improvements.

## Version 1.2.1 - 2026-07-13

- An opened Collectors job shows which tasks failed and why.

## Version 1.2.0 - 2026-07-13

- New Pipelines page: events in and out, drops and errors.
- New Collectors page: scheduled jobs, their runs and their failures.
- New Alerts page: seven built-in alerts sent by email.
- Overview shows the busiest routes.
- Worker Nodes shows groups whose nodes run different versions or configurations.
- Sources shows queue size and backpressure.
- The app is now called Vitals.

## Version 1.1.0 - 2026-07-13

- Initial release, with the Overview, Throughput, Sources, Routes, Destinations, Worker Nodes, Notifications and Data Value pages.
