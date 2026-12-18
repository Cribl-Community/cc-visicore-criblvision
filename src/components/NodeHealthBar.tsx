import { getNodeHealth } from '../api/health';
import type { NodePage } from '../api/client';
import { useAsync } from '../hooks/useAsync';
import { formatBytes } from '../lib/format';

/** A few failing nodes by name; nodes that delivered data show how much. */
function NodeList({ title, page, showSent }: { title: string; page: NodePage; showSent: boolean }) {
  if (page.items.length === 0) return null;
  return (
    <div style={{ marginTop: 10, fontSize: 12.5 }}>
      <div className="muted">
        {title} · showing {page.items.length} of {page.total.toLocaleString()}
      </div>
      {page.items.map((n) => (
        <div key={n.id}>
          {n.info.hostname ?? n.id}
          {n.disconnected ? ' · offline' : ''}
          {showSent ? ` · ${formatBytes(n.lastMetrics?.['total.out_bytes'] ?? 0)} sent` : ''}
        </div>
      ))}
    </div>
  );
}

/**
 * How many of the group's nodes see one Source or Destination as healthy,
 * warning, failing with data still flowing, or failing with no data, so a row
 * shows whether it fails everywhere or on a few nodes, and which ones.
 * Loaded once when the row is opened; hidden when no node reports it.
 */
export function NodeHealthBar({
  kind,
  type,
  id,
  group,
  totalNodes,
}: {
  kind: 'input' | 'output';
  type: string;
  id: string;
  group: string;
  totalNodes?: number;
}) {
  const health = useAsync(
    () =>
      totalNodes === undefined
        ? Promise.reject(new Error('Group node count is unavailable'))
        : getNodeHealth(kind, type, id, group, totalNodes),
    [kind, type, id, group, totalNodes],
  );
  if (health.loading && !health.data) return <div className="muted">Counting nodes…</div>;
  if (health.error) return <div className="muted">Could not count nodes: {health.error}</div>;
  if (!health.data) return null;
  const { healthy, warning, failingFlowing, failingNoData, unknown } = health.data;
  const parts = [
    { label: 'Healthy', nodes: healthy, color: 'var(--good)' },
    { label: 'Warning', nodes: warning, color: 'var(--warning)' },
    { label: 'Failing, data flowing', nodes: failingFlowing.total, color: 'color-mix(in srgb, var(--critical) 50%, transparent)' },
    { label: 'Failing, no data', nodes: failingNoData.total, color: 'var(--critical)' },
    { label: 'Unknown', nodes: unknown, color: 'var(--muted)' },
  ];
  const total = parts.reduce((sum, p) => sum + p.nodes, 0);
  // No node reports the item: nothing to show.
  if (total === unknown) return null;
  const pct = (n: number) => `${((n * 100) / total).toFixed(1)}%`;
  return (
    <div style={{ marginBottom: 14 }}>
      <div className="section-title" style={{ margin: '0 0 8px' }}>
        Nodes · {total.toLocaleString()} total
      </div>
      <div className="meter" style={{ display: 'flex' }}>
        {parts.map((p) => (
          <div key={p.label} style={{ width: pct(p.nodes), background: p.color }} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 16, marginTop: 6, fontSize: 12.5 }}>
        {parts.map((p) => (
          <span key={p.label}>
            <span style={{ color: p.color }}>●</span> {p.label} {p.nodes.toLocaleString()} ({pct(p.nodes)})
          </span>
        ))}
      </div>
      <NodeList title="Failing, no data" page={failingNoData} showSent={false} />
      <NodeList title="Failing, data flowing" page={failingFlowing} showSent />
    </div>
  );
}
