// Source and Destination health: the group roll-up from the Leader's metrics,
// and per-node counts from each node's own heartbeat.

import type { Health, MetricRow } from './types';
import {
  IS_DEMO,
  fetchNodeCount,
  fetchNodes,
  getInputStatus,
  getOutputStatus,
  runQuery,
  tag,
  whereForGroup,
  type IOStatusWithGroup,
  type NodePage,
} from './client';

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
  if (IS_DEMO) {
    const lists = await Promise.all(
      groupIds.map(async (g) => tag(await (kind === 'input' ? getInputStatus(g) : getOutputStatus(g)), g)),
    );
    return { items: lists.flat(), failed: [] };
  }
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
  /** Failing nodes whose last heartbeat shows bytes delivered. */
  failingFlowing: NodePage;
  /** Failing nodes that delivered nothing, as a firewall block would. */
  failingNoData: NodePage;
}

/**
 * Live per-node health of one Source or Destination. Each node's heartbeat
 * carries its own health per item in `lastMetrics`, keyed
 * "health.outputs:output:<type>:<id>" (0 healthy, 1 warning, 2 failing), the
 * same value the Edge Nodes page filters on. A failing node whose node-wide
 * `total.out_bytes` is not above zero delivered nothing to any Destination.
 * Four calls, run only when a row is opened; no nodes at all means none
 * reports the item.
 */
export async function getNodeHealth(
  kind: 'input' | 'output',
  type: string,
  id: string,
  group: string,
): Promise<NodeHealth> {
  if (IS_DEMO) {
    await new Promise((r) => setTimeout(r, 400));
    const node = (n: number, sent: number) => ({
      id: `demo-${n}`,
      status: 'healthy',
      group,
      info: { hostname: `demo-pc-${n}` },
      lastMetrics: { 'total.out_bytes': sent },
    });
    return {
      healthy: 37,
      warning: 2,
      failingFlowing: { items: [node(2, 52000), node(3, 8000)], total: 2 },
      failingNoData: { items: [node(1, 0)], total: 1 },
    };
  }
  const key = JSON.stringify(`health.${kind}s:${kind}:${type}:${id}`);
  const base = `group===${JSON.stringify(group)} && !!lastMetrics && lastMetrics[${key}] !== undefined`;
  const failing = `${base} && lastMetrics[${key}] === 2`;
  const sent = 'lastMetrics["total.out_bytes"] > 0';
  const page = { limit: FAILING_NODES_SHOWN };
  const [total, warning, failingFlowing, failingNoData] = await Promise.all([
    fetchNodeCount(base),
    fetchNodeCount(`${base} && lastMetrics[${key}] === 1`),
    fetchNodes(`${failing} && ${sent}`, page),
    fetchNodes(`${failing} && !(${sent})`, page),
  ]);
  // The calls are separate requests, so a node changing state between them can't push healthy below zero.
  const healthy = Math.max(0, total - warning - failingFlowing.total - failingNoData.total);
  return { healthy, warning, failingFlowing, failingNoData };
}
