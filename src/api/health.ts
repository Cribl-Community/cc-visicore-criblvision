// Source and Destination health: the group roll-up from the Leader's metrics,
// and per-node counts from each node's own heartbeat.

import type { Health, MetricRow } from './types';
import {
  IS_DEMO,
  fetchNodeCount,
  fetchNodes,
  runQuery,
  whereForGroup,
  type IOStatusWithGroup,
  type NodePage,
} from './client';
import { demoIOStatuses, demoNodeHealth } from './demo/health';

export interface IOStatuses {
  items: IOStatusWithGroup[];
  /** Groups whose status request failed — their health is unknown, not good. */
  failed: string[];
}

/**
 * A metric names a Source or Destination "type:id", or "type:id:protocol" for
 * a Source that listens on several (syslog reports udp and tcp separately).
 * The config, and so the rest of the app, knows it by id alone.
 */
function splitMetricObject(raw: string): { type: string; id: string } {
  const [type, id] = raw.split(':');
  return id === undefined ? { type: '', id: raw } : { type, id };
}

// The worst health reported in the last minute, so a process that reports less
// often than others can't be hidden; a recovered item turns Green within a minute.
const HEALTH_WINDOW_SECONDS = 60;
// Cribl reports health.inputs / health.outputs as 0 = Green, 1 = Yellow, 2 = Red.
const HEALTH_BY_VALUE: Health[] = ['Green', 'Yellow', 'Red'];

/**
 * Source or Destination health across several groups, each tagged with its
 * group, from one metrics query. Every running Source and Destination reports
 * its health every few seconds, so this needs no per-group config call: each of
 * those makes the leader start a config helper for the group, which on large
 * deployments trips its rate limit. Disabled items don't run, so they don't
 * appear. Where several worker processes report one item, the worst health
 * wins. If the query fails, every group is reported failed: unknown, not healthy.
 */
export async function getIOStatuses(kind: 'input' | 'output', groupIds: string[]): Promise<IOStatuses> {
  if (IS_DEMO) return demoIOStatuses(kind, groupIds);
  if (groupIds.length === 0) return { items: [], failed: [] };
  let rows: MetricRow[];
  try {
    rows = await runQuery({
      where: groupIds.map(whereForGroup).join(' || '),
      aggregations: [`max("health.${kind}s").as("health")`],
      splitBys: [kind, '__worker_group'],
      timeWindowSeconds: -1,
      earliestSeconds: HEALTH_WINDOW_SECONDS,
    });
  } catch {
    return { items: [], failed: groupIds };
  }
  const worst = new Map<string, { item: IOStatusWithGroup; value: number }>();
  for (const r of rows) {
    const raw = typeof r[kind] === 'string' ? (r[kind] as string) : '';
    // Only 0, 1 and 2 are health values; anything else (missing, blank) is skipped.
    const value = typeof r.health === 'string' && r.health.trim() !== '' ? Number(r.health) : r.health;
    if (!raw || typeof r.__worker_group !== 'string' || typeof value !== 'number' || !HEALTH_BY_VALUE[value]) continue;
    const { type, id } = splitMetricObject(raw);
    const key = `${r.__worker_group}::${id}`;
    if ((worst.get(key)?.value ?? -1) >= value) continue;
    worst.set(key, { item: { id, type, group: r.__worker_group, status: { health: HEALTH_BY_VALUE[value] } }, value });
  }
  return { items: [...worst.values()].map((w) => w.item), failed: [] };
}

/** Failing nodes listed by name under each count. */
const FAILING_NODES_SHOWN = 10;

/**
 * How one Source or Destination is doing on each node of its group. Failing
 * nodes are split by whether they still delivered data, and a few of each are
 * named so a blocked node can be found.
 */
export interface NodeHealth {
  healthy: number;
  warning: number;
  /** Failing nodes whose last heartbeat shows events delivered. */
  failingFlowing: NodePage;
  /** Failing nodes that delivered nothing, as a firewall block would. */
  failingNoData: NodePage;
  /** Nodes without a valid item health signal or, when failing, event count. */
  unknown: number;
}

/**
 * Live per-node health of one Source or Destination. Each node's heartbeat
 * carries its own health per item in `lastMetrics`, keyed
 * "health.outputs:output:<type>:<id>" (0 healthy, 1 warning, 2 failing), the
 * same value the Edge Nodes page filters on. Group workerCount supplies the
 * denominator so missing or invalid item health is counted as unknown. A
 * failing node is split by its node-wide `total.out_events` metric. Four calls
 * run only when a row is opened.
 */
export async function getNodeHealth(
  kind: 'input' | 'output',
  type: string,
  id: string,
  group: string,
  totalNodes?: number,
): Promise<NodeHealth> {
  if (IS_DEMO) return demoNodeHealth(group);
  const key = JSON.stringify(`health.${kind}s:${kind}:${type}:${id}`);
  const base = `group===${JSON.stringify(group)} && !!lastMetrics`;
  const health = `lastMetrics[${key}]`;
  const healthyFilter = `${base} && ${health} === 0`;
  const warningFilter = `${base} && ${health} === 1`;
  const failing = `${base} && ${health} === 2`;
  const outEvents = 'lastMetrics["total.out_events"]';
  const page = { limit: FAILING_NODES_SHOWN };
  const [groupNodes, healthyCount, warning, failingFlowing, failingNoData] = await Promise.all([
    // The group's workerCount is optional; count the group only when it is missing.
    totalNodes ?? fetchNodeCount(`group===${JSON.stringify(group)}`),
    fetchNodeCount(healthyFilter),
    fetchNodeCount(warningFilter),
    fetchNodes(`${failing} && ${outEvents} > 0`, page),
    fetchNodes(`${failing} && ${outEvents} === 0`, page),
  ]);
  // Nodes with no item health, an unexpected value, or a failing node without an
  // event count fall outside all four filters and are shown as unknown.
  // Separate requests can count a node that changes state in between twice.
  // Each part, worst first, takes only what is left of the group's node count,
  // so the parts never add up to more than the group.
  let left = groupNodes;
  const take = (n: number) => {
    const t = Math.min(n, Math.max(0, left));
    left -= t;
    return t;
  };
  const takePage = (p: NodePage) => {
    const total = take(p.total);
    return { items: p.items.slice(0, total), total };
  };
  const noData = takePage(failingNoData);
  const flowing = takePage(failingFlowing);
  const warn = take(warning);
  const healthy = take(healthyCount);
  return { healthy, warning: warn, failingFlowing: flowing, failingNoData: noData, unknown: Math.max(0, left) };
}
