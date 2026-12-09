// Caps concurrent Cribl API calls and, on 429, pauses all of them for Retry-After.
const MAX_IN_FLIGHT = 10;
const MAX_RETRIES = 3;
let inFlight = 0;
let pausedUntil = 0;
const waiting: (() => void)[] = [];

export async function limitedFetch(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    while (inFlight >= MAX_IN_FLIGHT || Date.now() < pausedUntil) {
      await new Promise<void>((resolve) =>
        inFlight >= MAX_IN_FLIGHT ? waiting.push(resolve) : setTimeout(resolve, pausedUntil - Date.now()),
      );
    }
    inFlight++;
    let res: Response;
    try {
      res = await fetch(url, init);
    } finally {
      inFlight--;
      waiting.shift()?.();
    }
    if (res.status !== 429) return res;
    const waitSeconds = Number(res.headers.get('retry-after')) || 5;
    pausedUntil = Math.max(pausedUntil, Date.now() + waitSeconds * 1000);
    if (attempt === MAX_RETRIES) return res;
  }
}
