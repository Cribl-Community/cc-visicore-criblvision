// Rolls node, Source, and Destination health up to one status per worker group.

import type { Group, Health, WorkerNode } from '../api/types';
import type { IOStatusWithGroup } from '../api/client';
import type { FleetNodes } from '../api/nodes';
import { countHealth, type HealthCounts } from './metrics';

export function nodeHealthy(w: WorkerNode): boolean {
  return w.status === 'healthy' && !w.disconnected;
}

/** Share of the node's disk in use; null when the node doesn't report it. */
export function diskPct(w: WorkerNode): number | null {
  const { totalDiskSpace, freeDiskSpace } = w.info;
  return totalDiskSpace && freeDiskSpace != null ? (1 - freeDiskSpace / totalDiskSpace) * 100 : null;
}

/** 'Empty' = the group has no nodes, so nothing in it is running. */
export type GroupStatus = Health | 'Empty';

export interface GroupSummary {
  id: string;
  type: string;
  /** Nodes in the group. */
  total: number;
  nodesDown: number;
  /**
   * The nodes to draw: every node when `nodes.length === total`, otherwise
   * (a group too large to draw) only its first few down nodes.
   */
  nodes: WorkerNode[];
  src: HealthCounts;
  dst: HealthCounts;
  status: GroupStatus;
  /** Source / Destination status could not be loaded for this group. */
  ioFailed: boolean;
  /** The group's nodes could not be loaded, so its node health is unknown. */
  nodesFailed: boolean;
}

/** Groups that have nodes but were not loaded, for one half of the map. */
export interface SkippedGroups {
  groups: number;
  /** Their nodes, as far as the Leader counts them. */
  nodes: number;
}

export interface FleetSummary {
  /** Loaded and empty groups, worst first. */
  groups: GroupSummary[];
  /** Groups left out of `groups` because the deployment has too many to load. */
  skipped: { workerGroups: SkippedGroups; edgeFleets: SkippedGroups };
}

const STATUS_ORDER: Record<GroupStatus, number> = { Red: 0, Yellow: 1, Green: 2, Unknown: 3, Empty: 4 };

function healthByGroup(items: IOStatusWithGroup[]): Map<string, (string | undefined)[]> {
  const byGroup = new Map<string, (string | undefined)[]>();
  for (const s of items) {
    const list = byGroup.get(s.group);
    if (list) list.push(s.status?.health);
    else byGroup.set(s.group, [s.status?.health]);
  }
  return byGroup;
}

/** Roll node, Source, and Destination health up to one status per group; worst first. */
export function summarizeGroups(
  groups: Group[],
  fleet: FleetNodes | null,
  inputs: IOStatusWithGroup[],
  outputs: IOStatusWithGroup[],
  /** Groups whose Source / Destination status could not be loaded. */
  failed: string[] = [],
): FleetSummary {
  const srcByGroup = healthByGroup(inputs);
  const dstByGroup = healthByGroup(outputs);
  const ioFailed = new Set(failed);
  const skipped = { workerGroups: { groups: 0, nodes: 0 }, edgeFleets: { groups: 0, nodes: 0 } };
  const summaries: GroupSummary[] = [];

  for (const g of groups) {
    if (fleet?.skipped.has(g.id)) {
      const side = g.type === 'edge' ? skipped.edgeFleets : skipped.workerGroups;
      side.groups += 1;
      side.nodes += fleet.skipped.get(g.id) ?? 0;
      continue;
    }
    const loaded = fleet?.loaded.get(g.id);
    const total = loaded?.total ?? 0;
    const nodesDown = loaded?.down ?? 0;
    const src = countHealth(srcByGroup.get(g.id) ?? []);
    const dst = countHealth(dstByGroup.get(g.id) ?? []);
    // A node down is the group's own problem; unhealthy Sources or Destinations
    // on healthy nodes mean the group is running but degraded.
    const status: GroupStatus = loaded?.failed
      ? 'Unknown'
      : total === 0
        ? 'Empty'
        : nodesDown > 0
          ? 'Red'
          : ioFailed.has(g.id)
            ? 'Unknown'
            : src.Red + dst.Red + src.Yellow + dst.Yellow > 0
              ? 'Yellow'
              : src.Unknown + dst.Unknown > 0
                ? 'Unknown'
                : 'Green';
    summaries.push({
      id: g.id,
      type: g.type,
      total,
      nodesDown,
      nodes: loaded?.nodes ?? [],
      src,
      dst,
      status,
      ioFailed: ioFailed.has(g.id),
      nodesFailed: !!loaded?.failed,
    });
  }
  summaries.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.id.localeCompare(b.id));
  return { groups: summaries, skipped };
}
