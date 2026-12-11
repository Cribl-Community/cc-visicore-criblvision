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

/** How many nodes report one Source or Destination as healthy, warning or failing. */
const FAILING_NODES_SHOWN = 10;

export interface NodeHealthCounts {
  healthy: number;
  warning: number;
  failing: number;
  /** Failing nodes that sent no data at all in their last heartbeat, as a firewall block would. */
  failingNoData: number;
}

/** Leader filter expressions for one Source or Destination's nodes, by what each node's own heartbeat says. */
function nodeFilters(kind: 'input' | 'output', type: string, id: string, group: string) {
  const key = JSON.stringify(`health.${kind}s:${kind}:${type}:${id}`);
  const base = `group===${JSON.stringify(group)} && !!lastMetrics && lastMetrics[${key}] !== undefined`;
  const failing = `${base} && lastMetrics[${key}] === 2`;
  return {
    base,
    warning: `${base} && lastMetrics[${key}] === 1`,
    failing,
    noData: `${failing} && !(lastMetrics["total.out_bytes"] > 0)`,
    stillSending: `${failing} && lastMetrics["total.out_bytes"] > 0`,
  };
}

/**
 * Live per-node health of one Source or Destination. Each node's heartbeat
 * carries its own health per item in `lastMetrics`, keyed
 * "health.outputs:output:<type>:<id>" (0 healthy, 1 warning, 2 failing), the
 * same value the Edge Nodes page filters on. A failing node whose node-wide
 * `total.out_bytes` is not above zero delivered nothing anywhere. Four count
 * calls, run only when a row is opened; all zero means no node reports the item.
 */
export async function getNodeHealthCounts(
  kind: 'input' | 'output',
  type: string,
  id: string,
  group: string,
): Promise<NodeHealthCounts> {
  if (IS_DEMO) {
    await new Promise((r) => setTimeout(r, 400));
    return { healthy: 37, warning: 2, failing: 3, failingNoData: 1 };
  }
  const f = nodeFilters(kind, type, id, group);
  const [total, warning, failing, failingNoData] = await Promise.all([
    fetchNodeCount(f.base),
    fetchNodeCount(f.warning),
    fetchNodeCount(f.failing),
    fetchNodeCount(f.noData),
  ]);
  // The counts are separate requests, so a node changing state between them can't push healthy below zero.
  return { healthy: Math.max(0, total - warning - failing), warning, failing, failingNoData: Math.min(failing, failingNoData) };
}

export interface FailingNodes {
  noData: NodePage;
  stillSending: NodePage;
}

/** A few of the nodes behind the failing counts, so a blocked node can be found by name. */
export async function getFailingNodes(
  kind: 'input' | 'output',
  type: string,
  id: string,
  group: string,
): Promise<FailingNodes> {
  if (IS_DEMO) {
    await new Promise((r) => setTimeout(r, 400));
    const node = (n: number, sent: number) => ({
      id: `demo-${n}`,
      status: 'healthy',
      group,
      info: { hostname: `demo-pc-${n}` },
      lastMetrics: { 'total.out_bytes': sent },
    });
    return { noData: { items: [node(1, 0)], total: 1 }, stillSending: { items: [node(2, 52000), node(3, 8000)], total: 2 } };
  }
  const f = nodeFilters(kind, type, id, group);
  const [noData, stillSending] = await Promise.all([
    fetchNodes(f.noData, { limit: FAILING_NODES_SHOWN }),
    fetchNodes(f.stillSending, { limit: FAILING_NODES_SHOWN }),
  ]);
  return { noData, stillSending };
}
