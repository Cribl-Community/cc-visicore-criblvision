import { useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';

// How many data loads are running right now, app-wide. Auto-refresh waits for
// this to reach zero, so a slow leader never gets a new round of requests
// stacked on top of the round it is still answering.
let pendingLoads = 0;
let lastLoadFinishedAt = 0;
const loadListeners = new Set<() => void>();

export function loadsInProgress(): number {
  return pendingLoads;
}

/** True while anything in the app is loading. */
export function useAnyLoading(): boolean {
  return useSyncExternalStore(
    (listener) => {
      loadListeners.add(listener);
      return () => loadListeners.delete(listener);
    },
    () => pendingLoads > 0,
  );
}

function countLoad(change: 1 | -1) {
  pendingLoads += change;
  loadListeners.forEach((listener) => listener());
}

/** When the most recent load finished, in ms since the epoch (0 before any has). */
export function lastLoadFinished(): number {
  return lastLoadFinishedAt;
}

/**
 * Marks one load as running and returns `finishLoad`, which marks it done.
 * Both "the request settled" and "the page went away" call `finishLoad`;
 * only the first call counts, so the total can't drift below the truth.
 */
export function startLoad(): () => void {
  countLoad(1);
  let finished = false;
  return function finishLoad() {
    if (finished) return;
    finished = true;
    lastLoadFinishedAt = Date.now();
    countLoad(-1);
  };
}

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

/** Plain values only, so that two lists of them can be compared as text. */
type LoadDep = string | number | boolean | null | undefined;

/**
 * Runs an async loader and tracks loading/error state. Re-runs whenever any
 * value in `deps` changes (e.g. selected group, time range, or refresh tick).
 * Keeps prior data visible while refetching so the UI doesn't flash empty.
 */
export function useAsync<T>(loader: () => Promise<T>, deps: LoadDep[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: null });

  const load = useEffectEvent(loader);
  const depsKey = JSON.stringify(deps);

  // New values start a new load, so show it as loading right away.
  const [loadingKey, setLoadingKey] = useState(depsKey);
  if (loadingKey !== depsKey) {
    setLoadingKey(depsKey);
    setState((s) => ({ ...s, loading: true, error: null }));
  }

  useEffect(() => {
    let alive = true;
    const finishLoad = startLoad();
    // Calling the loader inside the chain means even an error it throws before
    // returning a promise reaches .catch, and finishLoad still runs.
    Promise.resolve()
      .then(() => load())
      .then((data) => {
        if (alive) setState({ data, loading: false, error: null });
      })
      .catch((e: unknown) => {
        if (alive)
          setState((s) => ({
            ...s,
            loading: false,
            error: e instanceof Error ? e.message : String(e),
          }));
      })
      .finally(finishLoad);
    return () => {
      alive = false;
      // Nobody will see this result now, so it shouldn't hold back auto-refresh.
      finishLoad();
    };
  }, [depsKey]);

  return state;
}
