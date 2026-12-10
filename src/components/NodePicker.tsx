import { useEffect, useState } from 'react';
import { getNodePage } from '../api/nodes';
import type { WorkerNode } from '../api/types';
import { useAsync } from '../hooks/useAsync';
import { useDebounced } from '../hooks/useNodePage';

// A menu holds this many nodes; past that the search box narrows it down.
const PICKER_LIMIT = 100;
const SEARCH_DELAY_MS = 300;

/**
 * Picks one node of the selected group. The menu lists the first nodes in
 * hostname order; when the group has more than fit, a search box finds the
 * rest on the Leader. Picks the first node by itself when none is chosen or
 * the chosen one is not in the selected group.
 */
export function NodePicker({
  group,
  tick,
  value,
  onChange,
}: {
  /** Group the app is scoped to, or 'all'. */
  group: string;
  /** Refresh counter; reloads the menu when it changes. */
  tick: number;
  value: WorkerNode | null;
  onChange: (node: WorkerNode | null) => void;
}) {
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim(), SEARCH_DELAY_MS);
  const found = useAsync(() => getNodePage(group, query, 0, PICKER_LIMIT), [group, query, tick]);
  const page = found.loading ? null : found.data;

  useEffect(() => {
    if (!page) return;
    const fresh = value && page.items.find((w) => w.id === value.id);
    if (fresh) {
      // Same node, reloaded: pass on a changed process count, which callers size their requests by.
      if (fresh.workerProcesses !== value.workerProcesses) onChange(fresh);
      return;
    }
    const inGroup = !!value && (group === 'all' || value.group === group);
    // Not listed only because the menu is narrowed or cut short: keep the choice.
    if (inGroup && (query !== '' || page.total > page.items.length)) return;
    const first = page.items[0] ?? null;
    if (first?.id !== value?.id) onChange(first);
  }, [page, value, group, query, onChange]);

  const listed = found.data?.items ?? [];
  const options = value && !listed.some((w) => w.id === value.id) ? [value, ...listed] : listed;
  const total = found.data?.total ?? 0;

  return (
    <div className="node-picker">
      <div className="control">
        <select
          className="select"
          value={value?.id ?? ''}
          onChange={(e) => onChange(options.find((w) => w.id === e.target.value) ?? null)}
          disabled={options.length === 0}
        >
          {options.length === 0 && <option value="">No nodes</option>}
          {options.map((w) => (
            <option key={w.id} value={w.id}>
              {w.info.hostname ?? w.id}
            </option>
          ))}
        </select>
      </div>
      {(search !== '' || total > listed.length) && (
        <input
          className="select search-field"
          placeholder={`Search ${total.toLocaleString()} nodes…`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: 190 }}
        />
      )}
    </div>
  );
}
