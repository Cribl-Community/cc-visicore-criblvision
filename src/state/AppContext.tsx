import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { getGroups } from '../api/client';
import { lastLoadFinished, loadsInProgress, startLoad } from '../hooks/useAsync';
import { loadPrefs, savePrefs } from '../lib/prefs';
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
const DEFAULT_RANGE = TIME_RANGES[0];

const REFRESH_MS = 30000;
// How often to ask "is a refresh due?" Checking every second means the next
// refresh starts soon after slow loads finish, instead of a full cycle later.
const REFRESH_CHECK_MS = 1000;

interface AppState {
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

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [group, setGroup] = useState<string>('all');
  const [rangeId, setRangeId] = useState<string>(DEFAULT_RANGE.id);
  const [tick, setTick] = useState(0);
  const [lastRefresh, setLastRefresh] = useState(() => Date.now());
  // The refresh timer reads this ref, so it always sees the latest time without restarting.
  const lastRefreshRef = useRef(lastRefresh);

  const refreshNow = useCallback(() => {
    lastRefreshRef.current = Date.now();
    setTick((n) => n + 1);
    setLastRefresh(lastRefreshRef.current);
  }, []);

  // The group inventory reloads on every refresh, so a new group appears — and a
  // failed first load recovers — without reloading the page. A failed reload
  // keeps the groups already known.
  const prefsRestored = useRef(false);
  useEffect(() => {
    let alive = true;
    const finishLoad = startLoad();
    Promise.all([getGroups().catch(() => null), loadPrefs()])
      .then(([gs, prefs]) => {
        if (!alive || !gs) return;
        // Only groups that actually process data: stream + edge fleets.
        const usable = gs.filter((g) => g.type === 'stream' || g.type === 'edge');
        setGroups(usable);
        if (prefsRestored.current) return;
        prefsRestored.current = true;
        // Restore saved selections, ignoring a group that no longer exists.
        if (prefs.group && (prefs.group === 'all' || usable.some((g) => g.id === prefs.group))) {
          setGroup(prefs.group);
        }
        if (prefs.rangeId && TIME_RANGES.some((r) => r.id === prefs.rangeId)) {
          setRangeId(prefs.rangeId);
        }
      })
      .finally(() => {
        finishLoad();
        if (alive) setGroupsLoading(false);
      });
    return () => {
      alive = false;
      finishLoad();
    };
  }, [tick]);

  useEffect(() => {
    // The next refresh is due REFRESH_MS after the last refresh started or the last
    // load finished, whichever is later, so even a slow page gets a quiet gap between
    // rounds. It only runs while someone can see the tab and nothing is loading.
    const refreshIfDue = () => {
      const quietSince = Math.max(lastRefreshRef.current, lastLoadFinished());
      const due = Date.now() - quietSince >= REFRESH_MS;
      if (due && !document.hidden && loadsInProgress() === 0) refreshNow();
    };
    const timer = setInterval(refreshIfDue, REFRESH_CHECK_MS);
    document.addEventListener('visibilitychange', refreshIfDue);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfDue);
    };
  }, [refreshNow]);

  const range = useMemo(
    () => TIME_RANGES.find((r) => r.id === rangeId) ?? DEFAULT_RANGE,
    [rangeId],
  );

  const value = useMemo<AppState>(
    () => ({
      groups,
      groupsLoading,
      group,
      setGroup: (g: string) => {
        setGroup(g);
        savePrefs({ group: g });
      },
      range,
      setRangeId: (id: string) => {
        setRangeId(id);
        savePrefs({ rangeId: id });
      },
      tick,
      refresh: refreshNow,
      lastRefresh,
    }),
    [groups, groupsLoading, group, range, tick, lastRefresh, refreshNow],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used within AppProvider');
  return v;
}

/** Resolve the selected group into the concrete group ids to query. */
export function useGroupIds(): string[] {
  const { group, groups } = useApp();
  return group === 'all' ? groups.map((g) => g.id) : [group];
}
