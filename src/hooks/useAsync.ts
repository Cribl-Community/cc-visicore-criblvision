import { useEffect, useState } from 'react';

let inFlight = 0;

/** Number of loads in progress; auto-refresh waits until it is zero. */
export function loadsInProgress(): number {
  return inFlight;
}

/** Counts one load as in progress; the returned function ends it, and repeat calls do nothing. */
export function startLoad(): () => void {
  inFlight += 1;
  let done = false;
  return () => {
    if (!done) {
      done = true;
      inFlight -= 1;
    }
  };
}

export interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

/**
 * Runs an async loader and tracks loading/error state. Re-runs whenever any
 * value in `deps` changes (e.g. selected group, time range, or refresh tick).
 * Keeps prior data visible while refetching so the UI doesn't flash empty.
 */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: null });

  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    const done = startLoad();
    Promise.resolve()
      .then(loader)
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
      .finally(done);
    // A load the page no longer needs stops holding back auto-refresh.
    return () => {
      alive = false;
      done();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return state;
}
