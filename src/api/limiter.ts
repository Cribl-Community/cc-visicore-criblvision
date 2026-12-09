// Every Cribl API call goes through limitedFetch, which keeps the app polite to
// the leader: no more than MAX_IN_FLIGHT calls at once, and when the leader
// answers 429 Too Many Requests, every call waits out its Retry-After together.

// Enough parallel calls to load a page quickly without flooding the leader.
const MAX_IN_FLIGHT = 10;
const MAX_RETRIES = 3;
// Used when a 429 arrives without a usable Retry-After header.
const DEFAULT_RETRY_AFTER_SECONDS = 5;

let inFlight = 0;
// While Date.now() is before this, no call starts. Shared, because the leader's
// limit is shared: one 429 means every caller should back off.
let pausedUntil = 0;
// Callers waiting for a free slot, woken one at a time as slots free up.
const waitingForSlot: (() => void)[] = [];

export async function limitedFetch(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    // A loop, not an if: another caller may grab the slot first, or a new 429
    // may extend the pause while this one waits.
    while (inFlight >= MAX_IN_FLIGHT || Date.now() < pausedUntil) {
      await new Promise<void>((resolve) =>
        inFlight >= MAX_IN_FLIGHT ? waitingForSlot.push(resolve) : setTimeout(resolve, pausedUntil - Date.now()),
      );
    }
    inFlight++;
    let res: Response;
    try {
      res = await fetch(url, init);
    } finally {
      inFlight--;
      waitingForSlot.shift()?.();
    }
    if (res.status !== 429) return res;
    const waitSeconds = Number(res.headers.get('retry-after')) || DEFAULT_RETRY_AFTER_SECONDS;
    pausedUntil = Math.max(pausedUntil, Date.now() + waitSeconds * 1000);
    if (attempt === MAX_RETRIES) return res;
  }
}
