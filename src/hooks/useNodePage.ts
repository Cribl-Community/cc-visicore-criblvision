import { useEffect, useState } from 'react';
import { getNodePage } from '../api/nodes';
import type { WorkerNode } from '../api/types';
import { useAsync } from './useAsync';

/** Rows per page of a node table. */
export const NODE_PAGE_SIZE = 25;
// How long typing must pause before the search is sent to the Leader.
const SEARCH_DELAY_MS = 300;

/** `value`, but only after it has stopped changing for `delayMs`. */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

export interface NodePageState {
  /** The current page's nodes, in hostname order. */
  nodes: WorkerNode[];
  /** Nodes matching the selection and search, across all pages. */
  total: number;
  /** Zero-based page number. */
  page: number;
  setPage: (page: number) => void;
  /** The search box's text, as typed. */
  search: string;
  setSearch: (text: string) => void;
  /** True until the first page has arrived. */
  firstLoad: boolean;
  loading: boolean;
  error: string | null;
}

/**
 * One page at a time of the selected group's nodes, searched and sorted on
 * the Leader, so the table costs the same for 25 nodes or 50,000.
 */
export function useNodePage(group: string, tick: number): NodePageState {
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim(), SEARCH_DELAY_MS);
  // The page number belongs to one group and search; a different one starts at the first page.
  const scope = `${group}\n${query}`;
  const [position, setPosition] = useState({ scope, page: 0 });
  const page = position.scope === scope ? position.page : 0;

  const loaded = useAsync(
    () => getNodePage(group, query, page * NODE_PAGE_SIZE, NODE_PAGE_SIZE),
    [group, query, page, tick],
  );
  const total = loaded.data?.total ?? 0;

  // Nodes left since the last refresh: step back to the page that is now last.
  const lastPage = Math.max(0, Math.ceil(total / NODE_PAGE_SIZE) - 1);
  useEffect(() => {
    if (!loaded.loading && loaded.data && page > lastPage) setPosition({ scope, page: lastPage });
  }, [loaded.loading, loaded.data, page, lastPage, scope]);

  return {
    nodes: loaded.data?.items ?? [],
    total,
    page,
    setPage: (next) => setPosition({ scope, page: Math.max(0, next) }),
    search,
    setSearch,
    firstLoad: loaded.loading && !loaded.data,
    loading: loaded.loading,
    error: loaded.error,
  };
}
