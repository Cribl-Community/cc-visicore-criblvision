// The last Overview results, kept in the app's KV store so the page has numbers
// to show while live data loads. One record, shared by everyone who uses the app.

import { IS_DEMO } from '../api/client';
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
  /** Every group the saving user could see. Shown only to users who see the same ones. */
  visibleGroups: string;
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

const snapshotUrl = () => `${window.CRIBL_API_URL}/kvstore/vision/overview`;

/** The last saved results, or null when there are none or they can't be read. Never throws. */
export async function loadOverviewSnapshot(): Promise<OverviewSnapshot | null> {
  if (IS_DEMO) return null;
  try {
    // Not limitedFetch: this read must not wait behind the page's live calls.
    const res = await fetch(snapshotUrl(), { headers: { accept: 'application/json' } });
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
  if (IS_DEMO) return;
  const selection = `${snapshot.group} ${snapshot.rangeId}`;
  if (selection === lastSaved.selection && snapshot.at - lastSaved.at < SAVE_EVERY_MS) return;
  lastSaved = { selection, at: snapshot.at };
  try {
    await fetch(snapshotUrl(), {
      method: 'PUT',
      // text/plain for the same reason as in prefs.ts.
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ version: VERSION, ...snapshot }),
    });
  } catch {
    // A missed save only means older results next time; the next one is due in five minutes.
  }
}
