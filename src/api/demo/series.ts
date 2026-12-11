// Demo time series for charts: per-object volumes, worker processes and node load.

import type { MetricRow, WorkerNode } from '../types';
import { fixtures, type NodePoint, type NodeThroughputPoint } from '../client';

/** The demo deployment's nodes (demo mode only). */
export async function demoWorkers(): Promise<WorkerNode[]> {
  return (await fixtures()).workers.items;
}

/** A stable number from 0 to 996 per id, so each demo object keeps its own profile. */
export function demoHash(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 997;
  return h;
}

/** A multiplier from 0.75 to 1.25 that drifts with time, offset by `seed`. */
export function demoJitter(seed: number, end: number): number {
  return 0.75 + 0.5 * Math.abs(Math.sin(end / 977 + seed));
}

export function demoSeededJitter(id: string, end: number): number {
  return demoJitter(demoHash(id), end);
}

/** Synthetic per-bucket rows split by `dim`, one ramping rate per id. */
export function demoSplitRows(
  ids: string[],
  dim: string,
  rangeSeconds: number,
  bucketSeconds: number,
  perSecBase: number,
  alias: string,
): MetricRow[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const rows: MetricRow[] = [];
  ids.forEach((id, idx) => {
    const rate = perSecBase * (0.35 + ((idx + 1) / ids.length) * 0.9);
    for (let end = nowSec; end > nowSec - rangeSeconds; end -= bucketSeconds) {
      const v = Math.max(0, Math.round(rate * bucketSeconds * demoSeededJitter(id, end)));
      rows.push({ starttime: end - bucketSeconds, endtime: end, [dim]: id, [alias]: v });
    }
  });
  return rows;
}

export async function demoIds(dim: 'input' | 'output'): Promise<string[]> {
  const f = await fixtures();
  const rows = dim === 'input' ? f.topSourcesDefault : f.topDestsDefault;
  return [...new Set(rows.map((r) => String(r[dim] ?? '')))].filter(Boolean);
}

export function demoWorkerProcessRows(wpCount: number, rangeSeconds: number, bucketSeconds: number): MetricRow[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const rows: MetricRow[] = [];
  for (let wp = 0; wp < wpCount; wp++) {
    const id = `w${wp}`;
    const h = demoHash(id);
    const evRate = 35 * (0.35 + ((wp + 1) / wpCount) * 0.9);
    const cpuBase = 12 + (h % 40) + wp * 3;
    for (let end = nowSec; end > nowSec - rangeSeconds; end -= bucketSeconds) {
      const jitter = demoSeededJitter(id, end);
      const wave = Math.sin(end / 1800 + h) * 9 + Math.sin(end / 300 + h * 2) * 4;
      const events = Math.max(0, Math.round(evRate * bucketSeconds * jitter));
      rows.push({
        starttime: end,
        endtime: end,
        cribl_wp: id,
        events,
        bytes: Math.round(events * 1400),
        cpu: Math.min(99, Math.max(1, cpuBase + wave)),
      });
    }
  }
  return rows;
}

export function demoNodePoints(nodeId: string, rangeSeconds: number): NodePoint[] {
  // Deterministic per node: hash the id into a base load profile.
  const h = demoHash(nodeId);
  const baseCpu = 12 + (h % 45);
  const baseMem = 35 + (h % 40);
  const nowSec = Math.floor(Date.now() / 1000);
  const stepSec = Math.max(60, Math.floor(rangeSeconds / 48));
  const out: NodePoint[] = [];
  for (let t = nowSec - rangeSeconds; t <= nowSec; t += stepSec) {
    const wave = Math.sin(t / 1800 + h) * 8 + Math.sin(t / 300 + h * 2) * 4;
    out.push({
      t: t * 1000,
      cpu: Math.min(98, Math.max(1, baseCpu + wave)),
      memPct: Math.min(97, Math.max(5, baseMem + wave / 2)),
    });
  }
  return out;
}

export function demoNodeThroughput(nodeId: string, rangeSeconds: number): NodeThroughputPoint[] {
  const h = demoHash(nodeId);
  const baseInBps = 400_000 + (h % 900_000);
  const nowSec = Math.floor(Date.now() / 1000);
  const stepSec = Math.max(60, Math.floor(rangeSeconds / 48));
  const out: NodeThroughputPoint[] = [];
  for (let t = nowSec - rangeSeconds; t <= nowSec; t += stepSec) {
    const wave = 0.55 + 0.45 * Math.abs(Math.sin(t / 5400 + h));
    const inBps = baseInBps * wave;
    out.push({ t: t * 1000, inBytes: inBps * stepSec, outBytes: inBps * stepSec * 0.65 });
  }
  return out;
}

// 20 GB/day pairs with the demo usage data.
export const DEMO_LICENSE_QUOTA = 20 * 1024 ** 3;
