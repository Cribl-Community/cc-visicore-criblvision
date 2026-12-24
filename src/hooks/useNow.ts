import { useEffect, useState } from 'react';

const UPDATE_MS = 10_000;

/** The current time in ms, updated every 10 seconds so that text such as "5m ago" stays right. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), UPDATE_MS);
    return () => clearInterval(timer);
  }, []);

  return now;
}
