import { useMemo, useState } from 'react';
import { useApp } from '../state/AppContext';
import { useAsync } from '../hooks/useAsync';
import { getSystemInfo, getNodeMetrics, type NodePoint } from '../api/client';
import {
  fleetIsWhole,
  getFleetNodes,
  getFleetVersions,
  getNodeCounts,
  type FleetNodes,
  type FleetVersions,
} from '../api/nodes';
import { useNodePage, NODE_PAGE_SIZE } from '../hooks/useNodePage';
import { Card, StatTile, Loading, ErrorBanner, HealthBadge, Meter, Pager } from '../components/ui';
import { pressable } from '../lib/dom';
import { Sparkline } from '../components/charts/Sparkline';
import { HostMap, NodeDrawer } from '../components/FleetMap';
import { diskPct, summarizeGroups } from '../lib/fleet';
import { formatBytes, formatDuration, timeAgo } from '../lib/format';
import type { WorkerNode } from '../api/types';
import { useNow } from '../hooks/useNow';

// Per-node metrics are one API call each, so only the nodes on the current
// table page get sparklines, and only so far back (long windows return huge
// sample sets).
const MAX_SPARK_RANGE_SEC = 24 * 3600;

// Per-group config & software-version drift: a group is "drifting" when its
// nodes run more than one Cribl version, or run a version different from the
// leader's.
interface GroupDrift {
  id: string;
  configVersion?: string;
  upgradeVersion?: string;
  nodeCount: number;
  versions: string[];
  /** The group runs more versions than were looked up. */
  moreVersions: boolean;
  behindLeader: boolean;
}

/** True when any of these versions isn't the Leader's. */
function isBehindLeader(versions: string[], leaderVersion: string | undefined): boolean {
  const leaderShort = leaderVersion?.split('-')[0];
  return !!leaderShort && versions.some((v) => v.split('-')[0] !== leaderShort);
}

function computeDrift(
  groups: { id: string; configVersion?: string; upgradeVersion?: string }[],
  fleet: FleetNodes | null,
  versionsByGroup: FleetVersions['byGroup'] | null,
  leaderVersion: string | undefined,
): GroupDrift[] {
  return groups
    .map((g) => {
      const found = versionsByGroup?.get(g.id);
      const versions = found?.versions ?? [];
      return {
        id: g.id,
        configVersion: g.configVersion,
        upgradeVersion: g.upgradeVersion,
        nodeCount: fleet?.loaded.get(g.id)?.total ?? 0,
        versions,
        moreVersions: !!found?.more,
        behindLeader: isBehindLeader(versions, leaderVersion),
      };
    })
    .filter((g) => g.nodeCount > 0)
    .sort((a, b) => Number(b.versions.length > 1 || b.behindLeader) - Number(a.versions.length > 1 || a.behindLeader));
}

export function Nodes() {
  const { group, setGroup, range, tick, groups } = useApp();
  const [openNode, setOpenNode] = useState<WorkerNode | null>(null);
  const sys = useAsync(() => getSystemInfo(), [tick]);

  // Nodes are never loaded as one list: counts for the tiles, a bounded set per
  // group for the map and the drift table, and one page at a time for the table.
  const shownGroups = useMemo(() => (group === 'all' ? groups : groups.filter((g) => g.id === group)), [groups, group]);
  const idKey = shownGroups.map((g) => g.id).join(',');
  const counts = useAsync(() => getNodeCounts(group), [group, tick]);
  // Tagged with the selection it was loaded for, so one group's nodes are never shown as another's.
  const fleetLoad = useAsync(
    async () => {
      const nodes = await getFleetNodes(shownGroups);
      return { idKey, nodes, versions: await getFleetVersions(group, nodes) };
    },
    [idKey, tick],
  );
  const loaded = fleetLoad.data?.idKey === idKey ? fleetLoad.data : null;
  const fleetNodes = loaded?.nodes ?? null;
  const table = useNodePage(group, tick);
  const nodes = table.nodes;

  // A disconnected node can't answer for its own CPU or memory.
  const sparkIds = useMemo(() => nodes.filter((w) => !w.disconnected).map((w) => w.id), [nodes]);
  const sparkRange = Math.min(range.rangeSeconds, MAX_SPARK_RANGE_SEC);
  const nodeMetrics = useAsync<Record<string, NodePoint[]>>(
    async () => {
      const pairs = await Promise.all(
        sparkIds.map((id) =>
          getNodeMetrics(id, sparkRange)
            .then((pts) => [id, pts] as const)
            .catch(() => [id, [] as NodePoint[]] as const),
        ),
      );
      return Object.fromEntries(pairs);
    },
    [sparkIds.join(','), sparkRange, tick],
  );

  // Node health only here — Source / Destination health lives on the Overview map.
  const fleet = useMemo(() => summarizeGroups(shownGroups, fleetNodes, [], []), [shownGroups, fleetNodes]);

  const totalNodes = counts.data?.total;
  const healthy = counts.data?.healthy;
  const versions = fleetLoad.data?.versions.all;
  // Worker processes can only be added up when every node is loaded.
  const lastNodes = fleetLoad.data?.nodes;
  const totalWP = useMemo(() => {
    if (!lastNodes || !fleetIsWhole(lastNodes)) return null;
    let sum = 0;
    for (const g of lastNodes.loaded.values()) for (const w of g.nodes) sum += w.workerProcesses ?? 0;
    return sum;
  }, [lastNodes]);
  const now = useNow();
  const leader = sys.data;

  const drift = useMemo(
    () => computeDrift(shownGroups, fleetNodes, loaded?.versions.byGroup ?? null, leader?.BUILD?.VERSION),
    [shownGroups, fleetNodes, loaded, leader?.BUILD?.VERSION],
  );
  const driftingGroups = drift.filter((g) => g.versions.length > 1 || g.behindLeader);
  const mixedVersions = !!versions && versions.versions.length > 1;
  const behindLeader = !!versions && isBehindLeader(versions.versions, leader?.BUILD?.VERSION);

  function sparkCell(nodeId: string, key: 'cpu' | 'memPct') {
    const pts = nodeMetrics.data?.[nodeId];
    if (!pts || pts.length === 0) {
      return <span className="muted">{nodeMetrics.loading ? '…' : '—'}</span>;
    }
    const values = pts.map((p) => p[key]);
    const last = [...values].reverse().find((v): v is number => v != null);
    if (last == null) return <span className="muted">—</span>;
    const color = last > 90 ? 'var(--critical)' : last > 75 ? 'var(--warning)' : 'var(--good)';
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Sparkline values={values} color={color} />
        <span className="mono muted" style={{ fontSize: 11, width: 34 }}>
          {last.toFixed(0)}%
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-4">
        <StatTile label="Nodes" load={counts} value={totalNodes?.toLocaleString() ?? '—'} accent="var(--accent)" />
        <StatTile
          label="Healthy"
          load={counts}
          value={
            totalNodes !== undefined && healthy !== undefined
              ? `${healthy.toLocaleString()}/${totalNodes.toLocaleString()}`
              : '—'
          }
          accent={healthy === totalNodes ? 'var(--good)' : 'var(--critical)'}
        />
        <StatTile
          label="Worker Processes"
          load={fleetLoad}
          value={totalWP?.toLocaleString() ?? '—'}
          accent="var(--series-in)"
          foot={totalWP === null ? <span>not added up for large groups</span> : undefined}
        />
        <StatTile
          label="Versions"
          load={fleetLoad}
          value={versions ? `${versions.versions.length}${versions.more ? '+' : ''}` : '—'}
          accent={mixedVersions || behindLeader ? 'var(--warning)' : 'var(--good)'}
          foot={<span>{mixedVersions ? 'version drift' : behindLeader ? 'behind the Leader' : 'all aligned'}</span>}
        />
      </div>

      {leader && (
        <Card title="Leader" note={leader.BUILD?.VERSION ?? leader.distMode}>
          <div className="grid grid-4">
            <div className="kv">
              <span className="k">Hostname</span>
              <span className="v" style={{ fontVariant: 'normal' }}>
                {leader.hostname ?? '—'}
              </span>
            </div>
            <div className="kv">
              <span className="k">Uptime</span>
              <span className="v">{leader.uptime ? formatDuration(leader.uptime) : '—'}</span>
            </div>
            <div className="kv">
              <span className="k">Load avg</span>
              <span className="v">{leader.loadavg?.map((n) => n.toFixed(2)).join(' ') ?? '—'}</span>
            </div>
            <div className="kv">
              <span className="k">Memory used</span>
              <span className="v">
                {leader.memory?.total && leader.memory?.free
                  ? `${(((leader.memory.total - leader.memory.free) / leader.memory.total) * 100).toFixed(0)}%`
                  : '—'}
              </span>
            </div>
          </div>
        </Card>
      )}

      <Card
        title="Config & Version Drift"
        load={{ ...fleetLoad, data: loaded }}
        note={
          driftingGroups.length > 0
            ? `${driftingGroups.length} group${driftingGroups.length === 1 ? '' : 's'} drifting`
            : loaded
              ? 'all groups aligned'
              : undefined
        }
      >
        {drift.length === 0 ? (
          <div className="center-state">No groups with connected nodes for this selection</div>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th className="no-sort">Group</th>
                  <th className="no-sort num">Nodes</th>
                  <th className="no-sort">Committed Config</th>
                  <th className="no-sort">Node Versions</th>
                  <th className="no-sort">Leader {leader?.BUILD?.VERSION ?? ''}</th>
                  <th className="no-sort">Pending Upgrade</th>
                </tr>
              </thead>
              <tbody>
                {drift.map((g) => {
                  const mixed = g.versions.length > 1;
                  return (
                    <tr key={g.id}>
                      <td className="id-cell">{g.id}</td>
                      <td className="num">{g.nodeCount.toLocaleString()}</td>
                      <td className="mono muted">{g.configVersion?.slice(0, 9) ?? '—'}</td>
                      <td>
                        {g.versions.length === 0 ? (
                          <span className="muted">—</span>
                        ) : (
                          g.versions.map((v) => (
                            <span
                              key={v}
                              className="type-chip"
                              style={mixed ? { color: 'var(--warning)' } : undefined}
                            >
                              {v.split('-')[0]}
                            </span>
                          ))
                        )}
                        {g.moreVersions && <span className="muted"> and more</span>}
                      </td>
                      <td>
                        {mixed ? (
                          <HealthBadge health="Yellow" label="Mixed versions" />
                        ) : g.behindLeader ? (
                          <HealthBadge health="Yellow" label="Behind Leader" />
                        ) : (
                          <HealthBadge health="Green" label="Aligned" />
                        )}
                      </td>
                      <td className="mono muted">{g.upgradeVersion ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Node Map" note="a hexagon per node · click one for its detail">
        {fleetLoad.loading && !loaded ? (
          <Loading height={140} />
        ) : !loaded ? (
          <ErrorBanner message={fleetLoad.error ?? 'Could not load nodes'} />
        ) : (
          <HostMap
            summary={fleet}
            selected={group}
            onSelectGroup={setGroup}
            onSelectNode={setOpenNode}
            tick={tick}
            showIO={false}
          />
        )}
      </Card>

      <Card
        title="Worker & Edge Nodes"
        right={
          <input
            className="select"
            placeholder="Search hostname or id…"
            value={table.search}
            onChange={(e) => table.setSearch(e.target.value)}
            style={{ width: 200 }}
          />
        }
      >
        {table.firstLoad ? (
          <Loading />
        ) : table.error && nodes.length === 0 ? (
          <ErrorBanner message={table.error} />
        ) : table.total === 0 ? (
          <div className="center-state">
            {table.search.trim() ? 'No nodes match this search' : 'No connected nodes for this selection'}
          </div>
        ) : (
          <>
          <div className={`table-wrap${table.loading ? ' loading' : ''}`}>
            <table className="data">
              <thead>
                <tr>
                  <th className="no-sort">Host</th>
                  <th className="no-sort">Group</th>
                  <th className="no-sort">Status</th>
                  <th className="no-sort" style={{ minWidth: 130 }}>
                    CPU
                  </th>
                  <th className="no-sort" style={{ minWidth: 130 }}>
                    Mem
                  </th>
                  <th className="no-sort num">CPUs</th>
                  <th className="no-sort num">WP</th>
                  <th className="no-sort num">Memory</th>
                  <th className="no-sort" style={{ minWidth: 150 }}>
                    Disk used
                  </th>
                  <th className="no-sort">Version</th>
                  <th className="no-sort">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {nodes.map((w) => {
                  const disk = diskPct(w);
                  return (
                    <tr key={w.id} className="row-expandable" {...pressable(() => setOpenNode(w))}>
                      <td className="id-cell">{w.info.hostname ?? w.id.slice(0, 14)}</td>
                      <td>
                        <span className="type-chip">{w.group}</span>
                      </td>
                      <td>
                        <HealthBadge
                          health={w.status === 'healthy' && !w.disconnected ? 'Green' : 'Red'}
                          label={w.disconnected ? 'Disconnected' : w.status}
                        />
                      </td>
                      <td>{sparkCell(w.id, 'cpu')}</td>
                      <td>{sparkCell(w.id, 'memPct')}</td>
                      <td className="num">{w.info.cpus ?? '—'}</td>
                      <td className="num">{w.workerProcesses ?? '—'}</td>
                      <td className="num">{w.info.totalmem ? formatBytes(w.info.totalmem) : '—'}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Meter pct={disk ?? 0} />
                          <span className="mono muted" style={{ fontSize: 11, width: 34 }}>
                            {disk != null ? `${disk.toFixed(0)}%` : '—'}
                          </span>
                        </div>
                      </td>
                      <td className="mono muted">{w.info.cribl?.version ?? '—'}</td>
                      <td className="muted">{w.lastMsgTime ? timeAgo(w.lastMsgTime, now) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager page={table.page} pageSize={NODE_PAGE_SIZE} total={table.total} onPage={table.setPage} />
          </>
        )}
      </Card>

      {openNode && <NodeDrawer node={openNode} onClose={() => setOpenNode(null)} onSelectGroup={setGroup} />}
    </>
  );
}
