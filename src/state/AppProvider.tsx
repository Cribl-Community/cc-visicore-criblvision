import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getGroups } from '../api/client';
import { lastLoadFinished, loadsInProgress, startLoad } from '../hooks/useAsync';
import { loadPrefs, savePrefs } from '../lib/prefs';
import type { Group } from '../api/types';
import { AppContext, DEFAULT_RANGE, TIME_RANGES, type AppState } from './AppContext';

const REFRESH_MS = 30000;
// How often to ask "is a refresh due?" Checking every second means the next
// refresh starts soon after slow loads finish, instead of a full cycle later.
const REFRESH_CHECK_MS = 1000;

export function AppProvider({ children }: { children: ReactNode }) {
  const [settingsReady, setSettingsReady] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [rangeId, setRangeId] = useState<string>(DEFAULT_RANGE.id);
  const [tick, setTick] = useState(0);
  const [lastRefresh, setLastRefresh] = useState(() => Date.now());
  // The refresh timer reads this ref, so it always sees the latest time without restarting.
  const lastRefreshRef = useRef(lastRefresh);

  // A selected group that no longer exists falls back to every group, once the list is known.
  const group = groups.length === 0 || groups.some((g) => g.id === selectedGroup) ? selectedGroup : 'all';

  const refreshNow = useCallback(() => {
    lastRefreshRef.current = Date.now();
    setTick((n) => n + 1);
    setLastRefresh(lastRefreshRef.current);
  }, []);

  // Restored before any page renders, so pages load once, with the right group and range.
  useEffect(() => {
    void loadPrefs().then((prefs) => {
      if (prefs.group) setSelectedGroup(prefs.group);
      if (prefs.rangeId) setRangeId(prefs.rangeId);
      setSettingsReady(true);
    });
  }, []);

  // The group inventory reloads on every refresh, so a new group appears — and a
  // failed first load recovers — without reloading the page. A failed reload
  // keeps the groups already known.
  useEffect(() => {
    let alive = true;
    const finishLoad = startLoad();
    getGroups()
      .catch(() => null)
      .then((gs) => {
        if (!alive || !gs) return;
        // Only groups that actually process data: stream + edge fleets.
        const usable = gs.filter((g) => g.type === 'stream' || g.type === 'edge');
        setGroups(usable);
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
      settingsReady,
      groups,
      groupsLoading,
      group,
      setGroup: (g: string) => {
        setSelectedGroup(g);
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
    [settingsReady, groups, groupsLoading, group, range, tick, lastRefresh, refreshNow],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
