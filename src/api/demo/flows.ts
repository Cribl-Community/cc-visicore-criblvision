// Demo persistent queues, routes and pipelines.

import type { MetricRow } from '../types';
import type { OutputPQStat, PipelineStat } from '../client';
import { demoJitter } from './series';

// Demo backpressure/PQ profiles keyed by `${group}::${outputId}` — one output
// currently backpressured with a deep PQ, one that recovered earlier.
export const DEMO_PQ: Record<string, { pqBytes: number; peak: number; now: boolean; buckets: number }> = {
  'default::AIO_Splunk': { pqBytes: 3.2 * 1024 ** 3, peak: 4.1 * 1024 ** 3, now: true, buckets: 9 },
  'defaultHybrid::archive-lake': { pqBytes: 0, peak: 1.4 * 1024 ** 3, now: false, buckets: 3 },
};

// Source-side PQ demo: one source spooling to disk while its pipeline backs up.
export const DEMO_PQ_SOURCES: Record<string, { pqBytes: number; peak: number; now: boolean; buckets: number }> = {
  'default::in_syslog_tls': { pqBytes: 640 * 1024 ** 2, peak: 1.1 * 1024 ** 3, now: true, buckets: 5 },
};

export function demoPQStatsFrom(
  table: Record<string, { pqBytes: number; peak: number; now: boolean; buckets: number }>,
  group: string | 'all',
): OutputPQStat[] {
  return Object.entries(table)
    .map(([key, v]) => {
      const [g, id] = key.split('::');
      return {
        id,
        group: g,
        pqBytes: v.pqBytes,
        pqPeakBytes: v.peak,
        backpressureNow: v.now,
        backpressureBuckets: v.buckets,
      };
    })
    .filter((s) => group === 'all' || s.group === group);
}

// Demo PQ-size-over-time profiles: the backpressured entry ramps up toward
// its peak (the "PQ growing = destination can't keep up" signal this
// dashboard exists to catch); the recovered one decays back toward zero.
export function demoPQSeries(
  dim: 'input' | 'output',
  group: string | 'all',
  rangeSeconds: number,
  bucketSeconds: number,
): MetricRow[] {
  const table = dim === 'output' ? DEMO_PQ : DEMO_PQ_SOURCES;
  const entries = Object.entries(table).filter(([key]) => group === 'all' || key.startsWith(`${group}::`));
  const nowSec = Math.floor(Date.now() / 1000);
  const rows: MetricRow[] = [];
  for (const [key, v] of entries) {
    const [g, id] = key.split('::');
    for (let end = nowSec; end > nowSec - rangeSeconds; end -= bucketSeconds) {
      const frac = 1 - (nowSec - end) / rangeSeconds; // 0 at window start -> 1 now
      const val = v.now ? v.peak * Math.min(1, frac * 1.15) : v.peak * Math.max(0, 1 - frac * 1.4);
      rows.push({ starttime: end - bucketSeconds, endtime: end, [dim]: id, __worker_group: g, pqBytes: Math.max(0, val) });
    }
  }
  return rows;
}

// Demo mode has no captured route metrics, so synthesize per-route samples:
// steady senders plus a couple that went quiet, mirroring what the live
// query returns. `silentSeconds` is how long ago the route stopped reporting.
export const DEMO_ROUTES = [
  { route: 'default', group: 'default', eps: 1400, Bps: 980_000 },
  { route: 'syslog-to-s3', group: 'default', eps: 620, Bps: 710_000 },
  { route: 'firewall-archive', group: 'default', eps: 240, Bps: 380_000, silentSeconds: 3.4 * 3600 },
  { route: 'metrics-to-prometheus', group: 'defaultHybrid', eps: 900, Bps: 120_000 },
  { route: 'win-events', group: 'Windows_Fleet', eps: 310, Bps: 240_000, silentSeconds: 75 * 60 },
  { route: 'nessus-scans', group: 'tenable', eps: 45, Bps: 90_000 },
  { route: 'linux-journald', group: 'Linux_Fleet', eps: 150, Bps: 60_000 },
];

// Reduction factor per demo route (a filter/sampling step inside the route
// itself, distinct from a downstream pipeline's own reduction) — mirrors the
// Splunk dashboard's Route mode, which reports both in and out for routes
// (unlike pipelines, which only report event counts, no bytes, in core metrics).
export const DEMO_ROUTE_REDUCTION: Record<string, number> = {
  default: 0,
  'syslog-to-s3': 0.08,
  'firewall-archive': 0.42,
  'metrics-to-prometheus': 0,
  'win-events': 0.15,
  'nessus-scans': 0,
  'linux-journald': 0.05,
};

export function demoRouteRows(group: string | 'all', rangeSeconds: number, bucketSeconds: number): MetricRow[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const rows: MetricRow[] = [];
  for (const r of DEMO_ROUTES) {
    if (group !== 'all' && r.group !== group) continue;
    const silent = r.silentSeconds ?? 0;
    const reduction = 1 - (DEMO_ROUTE_REDUCTION[r.route] ?? 0);
    for (let end = nowSec; end > nowSec - rangeSeconds; end -= bucketSeconds) {
      if (nowSec - end < silent) continue; // the route's silent tail: no rows
      const jitter = demoJitter(r.route.length, end);
      const eventsIn = Math.round(r.eps * bucketSeconds * jitter);
      const bytesIn = Math.round(r.Bps * bucketSeconds * jitter);
      rows.push({
        starttime: end - bucketSeconds,
        endtime: end,
        route: r.route,
        name: r.route,
        __worker_group: r.group,
        eventsIn,
        bytesIn,
        eventsOut: Math.round(eventsIn * reduction),
        bytesOut: Math.round(bytesIn * reduction),
      });
    }
  }
  return rows;
}

// Demo pipelines: mostly clean, one dropping heavily (a filter pipeline), one erroring.
export const DEMO_PIPELINES = [
  { id: 'passthru', group: 'default', eps: 1200, dropPct: 0, errPct: 0 },
  { id: 'syslog-clean', group: 'default', eps: 640, dropPct: 0.35, errPct: 0 },
  { id: 'firewall-filter', group: 'default', eps: 410, dropPct: 0.82, errPct: 0 },
  { id: 'win-events-shape', group: 'Windows_Fleet', eps: 300, dropPct: 0.12, errPct: 0.03 },
  { id: 'metrics-rollup', group: 'defaultHybrid', eps: 900, dropPct: 0.55, errPct: 0 },
  { id: 'vectra-enrich', group: 'default', eps: 260, dropPct: 0.05, errPct: 0.11 },
  { id: 'journald-trim', group: 'Linux_Fleet', eps: 150, dropPct: 0.4, errPct: 0 },
];

export function demoPipelineStats(group: string | 'all', rangeSeconds: number): PipelineStat[] {
  return DEMO_PIPELINES.filter((p) => group === 'all' || p.group === group).map((p) => {
    const evIn = Math.round(p.eps * rangeSeconds);
    const dropped = Math.round(evIn * p.dropPct);
    const errors = Math.round(evIn * p.errPct);
    return { id: p.id, group: p.group, eventsIn: evIn, eventsOut: evIn - dropped - errors, dropped, errors };
  });
}

export function demoPipelineRows(group: string | 'all', rangeSeconds: number, bucketSeconds: number): MetricRow[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const rows: MetricRow[] = [];
  for (const p of DEMO_PIPELINES) {
    if (group !== 'all' && p.group !== group) continue;
    for (let end = nowSec; end > nowSec - rangeSeconds; end -= bucketSeconds) {
      const jitter = demoJitter(p.id.length, end);
      const eventsIn = Math.round(p.eps * bucketSeconds * jitter);
      rows.push({
        starttime: end - bucketSeconds,
        endtime: end,
        id: p.id,
        __worker_group: p.group,
        eventsIn,
        eventsOut: Math.round(eventsIn * (1 - p.dropPct - p.errPct)),
      });
    }
  }
  return rows;
}
