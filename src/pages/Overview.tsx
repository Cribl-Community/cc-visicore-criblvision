import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp, useGroupIds } from '../state/AppContext';
import { useAsync } from '../hooks/useAsync';
import {
  getThroughputSeries,
  getTopInputs,
  getTopOutputs,
  getTopRoutes,
  getMessages,
  type TopItem,
} from '../api/client';
import { getIOStatuses } from '../api/health';
import { getFleetNodes, getNodeCounts } from '../api/nodes';
import { useNodePage, NODE_PAGE_SIZE } from '../hooks/useNodePage';
import { Card, StatTile, BarList, Loading, ErrorBanner, HealthBadge, Meter, Pager } from '../components/ui';
import { TimeSeriesChart } from '../components/charts/TimeSeriesChart';
import { HealthDonut } from '../components/charts/HealthDonut';
import { HostMap, NodeDrawer } from '../components/FleetMap';
import { summarizeGroups } from '../lib/fleet';
import { loadOverviewSnapshot, saveOverviewSnapshot, type TopEntry } from '../lib/overviewSnapshot';
import type { WorkerNode } from '../api/types';
import { toPoints, sumAlias, countHealth } from '../lib/metrics';
import { formatBytes, formatCount, formatDate, formatPct, formatTime, reductionPct, timeAgo } from '../lib/format';
import { useNow } from '../hooks/useNow';

function topEntries(items: TopItem[] | null | undefined): TopEntry[] {
  return (items ?? []).slice(0, 8).map((s) => ({ id: s.id, value: s.bytes }));
}

/** Says that saved results are showing and how old they are. The word carries the meaning; the dot color only repeats it. */
function SavedNotice({ at }: { at: number }) {
  const now = useNow();
  const hours = (now - at) / 3_600_000;
  const [word, color] =
    hours < 1 ? ['Recent', 'var(--chart-1)'] : hours < 24 ? ['Older', 'var(--chart-4)'] : ['Old', 'var(--chart-2)'];
  const time = hours < 24 ? formatTime(at) : `${formatDate(at)}, ${formatTime(at)}`;
  return (
    <div className="saved-notice" role="status">
      <span className="spinner" />
      <span className="saved-dot" style={{ background: color }} />
      <span>
        <strong>{word}</strong> Showing results from {time} ({timeAgo(at, now)}). Updating…
      </span>
    </div>
  );
}

export function Overview() {
  const { group, groups, groupsLoading, setGroup, range, tick } = useApp();
  const navigate = useNavigate();
  const [openNode, setOpenNode] = useState<WorkerNode | null>(null);
  const groupIds = useGroupIds();
  const idKey = groupIds.join(',');
  const snapshot = useAsync(loadOverviewSnapshot, []);
  // Empty until the group list loads, so saved results wait for it.
  const visibleGroups = groups.map((g) => g.id).sort().join(',');
  const saved =
    visibleGroups &&
    snapshot.data?.visibleGroups === visibleGroups &&
    snapshot.data.group === group &&
    snapshot.data.rangeId === range.id
      ? snapshot.data
      : null;

  const tp = useAsync(
    // Tagged with the selection it was loaded for, so saved results are never labelled with another one.
    async () => ({ group, rangeId: range.id, rows: await getThroughputSeries(group, range.rangeSeconds, range.bucketSeconds) }),
    [group, range.id, tick],
  );
  const status = useAsync(
    // Null until groups are known: an empty answer would look like zero Sources and Destinations.
    () =>
      groupIds.length === 0
        ? Promise.resolve(null)
        : Promise.all([getIOStatuses('input', groupIds), getIOStatuses('output', groupIds)]),
    [idKey, tick],
  );
  const statusPending = !status.data && !status.error && (groupsLoading || groupIds.length > 0);
  const topIn = useAsync(() => getTopInputs(group, range.rangeSeconds), [group, range.id, tick]);
  const topOut = useAsync(() => getTopOutputs(group, range.rangeSeconds), [group, range.id, tick]);
  const topRoutes = useAsync(() => getTopRoutes(group, range.rangeSeconds), [group, range.id, tick]);
  // Nodes are never loaded as one list: counts for the tile, a bounded set per
  // group for the map, and one page at a time for the table.
  const shownGroups = useMemo(() => (group === 'all' ? groups : groups.filter((g) => g.id === group)), [groups, group]);
  const nodeCounts = useAsync(() => getNodeCounts(group), [group, tick]);
  // Tagged with the selection it was loaded for, so one group's nodes are never drawn as another's.
  const fleetKey = shownGroups.map((g) => g.id).join(',');
  const fleetLoad = useAsync(async () => ({ fleetKey, nodes: await getFleetNodes(shownGroups) }), [fleetKey, tick]);
  const fleetNodes = fleetLoad.data?.fleetKey === fleetKey ? fleetLoad.data.nodes : null;
  const table = useNodePage(group, tick);
  const messages = useAsync(() => getMessages(), [tick]);

  // Saved results stand in only while a card's first live load is running. A failed load never falls back to them.
  const savedFor = (load: { data: unknown; loading: boolean }) => (load.loading && !load.data ? saved : null);
  const savedStatus = statusPending ? saved : null;
  const showingSaved = Boolean(savedStatus) || [tp, nodeCounts, topIn, topOut, topRoutes, messages].some(savedFor);

  const rows = tp.data?.rows ?? savedFor(tp)?.rows ?? [];
  const bytesIn = sumAlias(rows, 'bytesIn');
  const bytesOut = sumAlias(rows, 'bytesOut');
  const eventsIn = sumAlias(rows, 'eventsIn');
  const reduction = reductionPct(bytesIn, bytesOut);
  const nodes = nodeCounts.data ?? savedFor(nodeCounts)?.nodes;

  const inputs = useMemo(() => status.data?.[0].items ?? [], [status.data]);
  const outputs = useMemo(() => status.data?.[1].items ?? [], [status.data]);
  // Groups whose status request failed: their health is unknown, not good.
  const failedGroups = useMemo(
    () => [...new Set([...(status.data?.[0].failed ?? []), ...(status.data?.[1].failed ?? [])])],
    [status.data],
  );
  const srcHealth = status.data ? countHealth(inputs.map((s) => s.status?.health)) : (savedStatus?.srcHealth ?? countHealth([]));
  const dstHealth = status.data ? countHealth(outputs.map((s) => s.status?.health)) : (savedStatus?.dstHealth ?? countHealth([]));

  const fleet = useMemo(
    () => summarizeGroups(shownGroups, fleetNodes, inputs, outputs, failedGroups),
    [shownGroups, fleetNodes, inputs, outputs, failedGroups],
  );

  const errCount = messages.data
    ? messages.data.filter((m) => m.severity === 'error').length
    : (savedFor(messages)?.errCount ?? 0);
  const warnCount = messages.data
    ? messages.data.filter((m) => m.severity === 'warn').length
    : (savedFor(messages)?.warnCount ?? 0);

  const topSources = topIn.data ? topEntries(topIn.data) : (savedFor(topIn)?.topSources ?? []);
  const topDestinations = topOut.data ? topEntries(topOut.data) : (savedFor(topOut)?.topDestinations ?? []);
  const topRoutesList = topRoutes.data ? topEntries(topRoutes.data) : (savedFor(topRoutes)?.topRoutes ?? []);

  useEffect(() => {
    const loads = [tp, status, nodeCounts, topIn, topOut, topRoutes, messages];
    if (loads.some((load) => load.loading || load.error || !load.data) || failedGroups.length > 0) return;
    if (!tp.data || !nodeCounts.data || !visibleGroups) return;
    void saveOverviewSnapshot({
      at: Date.now(),
      visibleGroups,
      group: tp.data.group,
      rangeId: tp.data.rangeId,
      rows: tp.data.rows,
      nodes: nodeCounts.data,
      errCount,
      warnCount,
      srcHealth,
      dstHealth,
      topSources,
      topDestinations,
      topRoutes: topRoutesList,
    });
    // Runs when results arrive, not when the selection changes: until then the numbers belong to the old selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tp.data, status.data, nodeCounts.data, topIn.data, topOut.data, topRoutes.data, messages.data, visibleGroups]);

  const secs = range.rangeSeconds;

  return (
    <>
      {saved && showingSaved && <SavedNotice at={saved.at} />}
      <div className="grid grid-4">
        <StatTile
          label="Data In"
          value={formatBytes(bytesIn)}
          accent="var(--series-in)"
          foot={<span>{formatCount(eventsIn)} events · {formatBytes(bytesIn / secs)}/s</span>}
          onClick={() => navigate('/throughput')}
        />
        <StatTile
          label="Data Out"
          value={formatBytes(bytesOut)}
          accent="var(--series-out)"
          foot={<span>{formatBytes(bytesOut / secs)}/s avg</span>}
          onClick={() => navigate('/throughput')}
        />
        <StatTile
          label="Data Reduction"
          value={formatPct(reduction, 1)}
          accent={reduction >= 0 ? 'var(--good)' : 'var(--warning)'}
          delta={{
            text: `${formatBytes(Math.abs(bytesIn - bytesOut))} ${
              reduction >= 0 ? 'removed' : 'added by clones'
            }`,
            dir: reduction > 0 ? 'up' : reduction < 0 ? 'down' : 'flat',
          }}
          foot={<span>in → out, this window</span>}
          onClick={() => navigate('/route-pipeline-reductions')}
        />
        <StatTile
          label="Healthy Nodes"
          value={
            nodes
              ? `${nodes.healthy.toLocaleString()}/${nodes.total.toLocaleString()}`
              : '—'
          }
          accent={
            errCount > 0 || srcHealth.Red + dstHealth.Red > 0
              ? 'var(--critical)'
              : warnCount > 0 || failedGroups.length > 0
                ? 'var(--warning)'
                : 'var(--good)'
          }
          foot={
            <span>
              {srcHealth.Red + dstHealth.Red} unhealthy IO · {errCount} err · {warnCount} warn
            </span>
          }
          onClick={() => navigate('/nodes')}
        />
      </div>

      <Card
        title="Worker Groups & Edge Fleets"
        note={group === 'all' ? 'a hexagon per node · click one for its detail, or a group name to focus on it' : undefined}
        right={
          group !== 'all' ? (
            <button className="btn btn-sm" onClick={() => setGroup('all')}>
              ← All groups
            </button>
          ) : undefined
        }
      >
        {groupsLoading || statusPending || (fleetLoad.loading && !fleetNodes) ? (
          <Loading height={140} />
        ) : !fleetNodes ? (
          <ErrorBanner message={fleetLoad.error ?? 'Could not load nodes'} />
        ) : (
          <HostMap
            summary={fleet}
            selected={group}
            onSelectGroup={setGroup}
            onSelectNode={setOpenNode}
            tick={tick}
          />
        )}
      </Card>

      {openNode && <NodeDrawer node={openNode} onClose={() => setOpenNode(null)} onSelectGroup={setGroup} />}

      <div className="grid grid-3">
        <Card title="Throughput (bytes in / out)" className="col-span-2" note={range.label}>
          {tp.loading && !tp.data && !savedFor(tp) ? (
            <Loading />
          ) : tp.error ? (
            <ErrorBanner message={tp.error} />
          ) : (
            <TimeSeriesChart
              height={240}
              valueFormat={formatBytes}
              dateAxis={range.rangeSeconds > 86400}
              series={[
                { name: 'Bytes In', color: 'var(--series-in)', points: toPoints(rows, 'bytesIn') },
                { name: 'Bytes Out', color: 'var(--series-out)', points: toPoints(rows, 'bytesOut') },
              ]}
            />
          )}
        </Card>

        <Card title="I/O Health">
          {statusPending && !savedStatus ? (
            <Loading height={240} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div>
                <div className="section-title" style={{ marginBottom: 10 }}>
                  Sources
                </div>
                <HealthDonut counts={srcHealth} size={120} />
              </div>
              <div>
                <div className="section-title" style={{ marginBottom: 10 }}>
                  Destinations
                </div>
                <HealthDonut counts={dstHealth} size={120} />
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-3">
        <Card title="Top Sources" note="by volume in">
          {topIn.loading && !topIn.data && !savedFor(topIn) ? (
            <Loading />
          ) : (
            <BarList
              color="var(--series-in)"
              formatValue={formatBytes}
              items={topSources}
            />
          )}
        </Card>
        <Card title="Top Destinations" note="by volume out">
          {topOut.loading && !topOut.data && !savedFor(topOut) ? (
            <Loading />
          ) : (
            <BarList
              color="var(--series-out)"
              formatValue={formatBytes}
              items={topDestinations}
            />
          )}
        </Card>
        <Card title="Top Routes" note="by volume in">
          {topRoutes.loading && !topRoutes.data && !savedFor(topRoutes) ? (
            <Loading />
          ) : (
            <BarList
              color="var(--accent)"
              formatValue={formatBytes}
              items={topRoutesList}
            />
          )}
        </Card>
      </div>

      <Card
        title="Worker & Edge Nodes"
        right={
          <input
            className="select search-field"
            placeholder="Search hostname or id…"
            value={table.search}
            onChange={(e) => table.setSearch(e.target.value)}
            style={{ width: 200 }}
          />
        }
      >
        {table.firstLoad ? (
          <Loading />
        ) : table.error && table.nodes.length === 0 ? (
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
                    <th className="no-sort">CPUs</th>
                    <th className="no-sort">Memory</th>
                    <th className="no-sort" style={{ width: 160 }}>
                      Disk
                    </th>
                    <th className="no-sort">Version</th>
                  </tr>
                </thead>
                <tbody>
                  {table.nodes.map((w) => {
                    const disk =
                      w.info.totalDiskSpace && w.info.freeDiskSpace
                        ? (1 - w.info.freeDiskSpace / w.info.totalDiskSpace) * 100
                        : 0;
                    return (
                      <tr key={w.id}>
                        <td className="id-cell">{w.info.hostname ?? w.id.slice(0, 12)}</td>
                        <td>
                          <span className="type-chip">{w.group}</span>
                        </td>
                        <td>
                          <HealthBadge
                            health={w.status === 'healthy' && !w.disconnected ? 'Green' : 'Red'}
                            label={w.disconnected ? 'Disconnected' : w.status}
                          />
                        </td>
                        <td className="mono">{w.info.cpus ?? '—'}</td>
                        <td className="mono">{w.info.totalmem ? formatBytes(w.info.totalmem) : '—'}</td>
                        <td>
                          <Meter pct={disk} />
                        </td>
                        <td className="mono muted">{w.info.cribl?.version ?? '—'}</td>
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
    </>
  );
}
