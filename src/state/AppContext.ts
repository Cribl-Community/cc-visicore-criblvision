import { createContext, useContext } from 'react';
import type { Group } from '../api/types';

export interface TimeRange {
  id: string;
  label: string;
  rangeSeconds: number;
  bucketSeconds: number;
}

export const TIME_RANGES: TimeRange[] = [
  { id: '1h', label: 'Last 1 hour', rangeSeconds: 3600, bucketSeconds: 60 },
  { id: '6h', label: 'Last 6 hours', rangeSeconds: 21600, bucketSeconds: 300 },
  { id: '24h', label: 'Last 24 hours', rangeSeconds: 86400, bucketSeconds: 900 },
  { id: '7d', label: 'Last 7 days', rangeSeconds: 604800, bucketSeconds: 3600 },
];

// New users start on the shortest range: it's the quickest to load on large
// deployments. A range the user picked before is restored from their preferences.
export const DEFAULT_RANGE = TIME_RANGES[0];

export interface AppState {
  /** False until the saved group and range are restored; pages wait for it. */
  settingsReady: boolean;
  groups: Group[];
  groupsLoading: boolean;
  /** Selected group id, or 'all' for every worker/edge group. */
  group: string;
  setGroup: (g: string) => void;
  range: TimeRange;
  setRangeId: (id: string) => void;
  /** Increments on each auto-refresh tick or manual refresh; effects depend on it. */
  tick: number;
  refresh: () => void;
  lastRefresh: number;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(AppContext);
  if (!v) throw new Error('useApp must be used within AppProvider');
  return v;
}

/** Resolve the selected group into the concrete group ids to query. */
export function useGroupIds(): string[] {
  const { group, groups } = useApp();
  return group === 'all' ? groups.map((g) => g.id) : [group];
}
