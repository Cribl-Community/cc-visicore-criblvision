// Demo-mode answers for ../health.ts: fixtures and made-up nodes, never the Leader.

import { getInputStatus, getOutputStatus, tag } from '../client';
import type { IOStatuses, NodeHealth } from '../health';

export async function demoIOStatuses(kind: 'input' | 'output', groupIds: string[]): Promise<IOStatuses> {
  const lists = await Promise.all(
    groupIds.map(async (g) => tag(await (kind === 'input' ? getInputStatus(g) : getOutputStatus(g)), g)),
  );
  return { items: lists.flat(), failed: [] };
}

export async function demoNodeHealth(group: string): Promise<NodeHealth> {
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
    unknown: 0,
  };
}
