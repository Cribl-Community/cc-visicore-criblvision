// The signed-in user's last Overview results, kept in the app's KV store so the
// page has numbers to show while live data loads. Stored per user, because users
// can have access to different groups.

import { getCurrentUser, IS_DEMO } from '../api/client';
import type { NodeCounts } from '../api/nodes';
import type { MetricRow } from '../api/types';
import type { HealthCounts } from './metrics';

/** Raise this when the saved shape changes, so older records are ignored. */
const VERSION = 1;
const SAVE_EVERY_MS = 5 * 60_000;

export interface TopEntry {
  id: string;
  value: number;
}

export interface OverviewSnapshot {
  at: number;
  group: string;
  rangeId: string;
  rows: MetricRow[];
  nodes: NodeCounts;
  errCount: number;
  warnCount: number;
  srcHealth: HealthCounts;
  dstHealth: HealthCounts;
  topSources: TopEntry[];
  topDestinations: TopEntry[];
  topRoutes: TopEntry[];
}

/** Where this user's record lives, or null in demo mode or when the user is unknown. */
async function snapshotUrl(): Promise<string | null> {
  const user = IS_DEMO ? null : await getCurrentUser();
  if (!user?.id) return null;
  // Cribl answers 404 for any key holding a "|", which many user ids contain, even when it is percent-encoded.
  const key = user.id.replace(/[^A-Za-z0-9-]/g, (c) => `_${c.charCodeAt(0).toString(16)}`);
  return `${window.CRIBL_API_URL}/kvstore/vision/overview/${key}`;
}

/** The user's last results, or null when there are none or they can't be read. Never throws. */
export async function loadOverviewSnapshot(): Promise<OverviewSnapshot | null> {
  try {
    const url = await snapshotUrl();
    if (!url) return null;
    // Not limitedFetch: this read must not wait behind the page's live calls.
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const saved = (await res.json()) as (OverviewSnapshot & { version?: number }) | null;
    return saved?.version === VERSION ? saved : null;
  } catch {
    return null;
  }
}

let lastSaved = { selection: '', at: 0 };

/** Save the results, at most once every five minutes for the same group and range. Best-effort. */
export async function saveOverviewSnapshot(snapshot: OverviewSnapshot): Promise<void> {
  const selection = `${snapshot.group} ${snapshot.rangeId}`;
  if (selection === lastSaved.selection && snapshot.at - lastSaved.at < SAVE_EVERY_MS) return;
  lastSaved = { selection, at: snapshot.at };
  try {
    const url = await snapshotUrl();
    if (!url) return;
    await fetch(url, {
      method: 'PUT',
      // text/plain for the same reason as in prefs.ts.
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ version: VERSION, ...snapshot }),
    });
  } catch {
    // A missed save only means older results next time; the next one is due in five minutes.
  }
}
