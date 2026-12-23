// Persisted user preferences. Inside Cribl they live in the app's scoped
// KV store (survives across browsers/devices); in demo mode they fall back to
// localStorage. Reads happen once per session; writes are debounced and
// fire-and-forget — prefs are never worth blocking the UI over.

import { useCallback, useEffect, useState } from 'react';

import { limitedFetch } from '../api/limiter';

export interface CoverageLastRun {
  at: number;
  rangeId: string;
  expected: number;
  found: number;
  deployed: number;
  connected: number;
  active: number;
  online?: number;
  sent?: number;
}

export interface CoverageStoredList {
  fileName: string;
  hosts: number;
  uploadedAt: number;
  uploadedBy?: string;
}

export interface CoveragePrefs {
  groups: string[];
  validationQuery: string;
  hostField: string;
  lastRun?: CoverageLastRun;
}

export interface Prefs {
  coverage?: CoveragePrefs;
  coverageList?: CoverageStoredList;
  /** Selected worker group ('all' or a group id). */
  group?: string;
  /** Selected time range id (must match a TIME_RANGES id). */
  rangeId?: string;
  /** Route Health stall threshold, seconds. */
  stallSeconds?: number;
  /** Data Value downstream cost, $/GB. */
  priceGB?: number;
  /** Search alerts: who receives the email (never shipped — set per install). */
  alertEmailTo?: string;
  alertEmailCc?: string;
  alertEmailBcc?: string;
}

const API_URL = (typeof window !== 'undefined' && window.CRIBL_API_URL) || '';
const KV_URL = `${API_URL}/kvstore/vision/prefs`;
const LS_KEY = 'cribl-vision-prefs';
const SAVE_DEBOUNCE_MS = 600;

let cache: Prefs = {};
/** Changes made here that aren't saved yet. */
let pending: Partial<Prefs> = {};
let loadPromise: Promise<Prefs> | null = null;

function sanitize(v: unknown): Prefs {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  const p: Prefs = {};
  if (typeof o.group === 'string') p.group = o.group;
  if (typeof o.rangeId === 'string') p.rangeId = o.rangeId;
  if (typeof o.stallSeconds === 'number') p.stallSeconds = o.stallSeconds;
  if (typeof o.priceGB === 'number') p.priceGB = o.priceGB;
  if (typeof o.alertEmailTo === 'string') p.alertEmailTo = o.alertEmailTo;
  if (typeof o.alertEmailCc === 'string') p.alertEmailCc = o.alertEmailCc;
  if (typeof o.alertEmailBcc === 'string') p.alertEmailBcc = o.alertEmailBcc;
  if (o.coverage && typeof o.coverage === 'object') {
    const c = o.coverage as Record<string, unknown>;
    const coverage: CoveragePrefs = {
      groups: Array.isArray(c.groups) ? c.groups.filter((group): group is string => typeof group === 'string') : [],
      validationQuery: typeof c.validationQuery === 'string' ? c.validationQuery : '',
      hostField: typeof c.hostField === 'string' ? c.hostField : 'host',
    };
    if (c.lastRun && typeof c.lastRun === 'object') {
      const run = c.lastRun as Record<string, unknown>;
      if (
        typeof run.at === 'number' &&
        typeof run.rangeId === 'string' &&
        typeof run.expected === 'number' &&
        typeof run.found === 'number' &&
        typeof run.deployed === 'number' &&
        typeof run.connected === 'number' &&
        typeof run.active === 'number'
      ) {
        coverage.lastRun = {
          at: run.at,
          rangeId: run.rangeId,
          expected: run.expected,
          found: run.found,
          deployed: run.deployed,
          connected: run.connected,
          active: run.active,
          ...(typeof run.online === 'number' && typeof run.sent === 'number' ? { online: run.online, sent: run.sent } : {}),
        };
      }
    }
    p.coverage = coverage;
  }
  if (o.coverageList && typeof o.coverageList === 'object') {
    const list = o.coverageList as Record<string, unknown>;
    if (
      typeof list.fileName === 'string' &&
      typeof list.hosts === 'number' &&
      Number.isFinite(list.hosts) &&
      typeof list.uploadedAt === 'number' &&
      Number.isFinite(list.uploadedAt)
    ) {
      p.coverageList = {
        fileName: list.fileName,
        hosts: list.hosts,
        uploadedAt: list.uploadedAt,
        ...(typeof list.uploadedBy === 'string' && list.uploadedBy ? { uploadedBy: list.uploadedBy } : {}),
      };
    }
  }
  return p;
}

/** True once a record has been read or saved, so a later failure can't mean "nothing saved yet". */
let recordExists = false;

/** The saved prefs ({} when nothing is saved yet), or null when they can't be read. */
async function readPrefs(): Promise<Prefs | null> {
  try {
    if (!API_URL) return sanitize(JSON.parse(localStorage.getItem(LS_KEY) ?? '{}'));
    const res = await limitedFetch(KV_URL, { headers: { accept: 'application/json' } });
    if (res.status === 404) return {};
    if (!res.ok) return null;
    const body: unknown = await res.json();
    // KV entries may come back either raw or wrapped as { value: ... }.
    const inner =
      body && typeof body === 'object' && 'value' in (body as Record<string, unknown>)
        ? (body as Record<string, unknown>).value
        : body;
    recordExists = true;
    return sanitize(inner);
  } catch {
    // Some Cribl builds throw, instead of answering 404, for a record that was never saved.
    return recordExists ? null : {};
  }
}

/** Read the prefs again, keeping changes not saved yet. Never throws. */
export async function refreshPrefs(): Promise<Prefs> {
  const saved = await readPrefs();
  cache = { ...(saved ?? cache), ...pending };
  return cache;
}

/** Load prefs once; concurrent callers share the same promise. Never throws. */
export function loadPrefs(): Promise<Prefs> {
  loadPromise ??= refreshPrefs();
  return loadPromise;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Save changed prefs (debounced, best-effort). */
export function savePrefs(patch: Partial<Prefs>): void {
  cache = { ...cache, ...patch };
  pending = { ...pending, ...patch };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const saved = await readPrefs();
    // Saving without the latest copy could erase a colleague's changes. Ours go out with the next save.
    if (!saved) return;
    cache = { ...saved, ...pending };
    pending = {};
    const data = JSON.stringify(cache);
    if (!API_URL) {
      try {
        localStorage.setItem(LS_KEY, data);
      } catch {
        // storage full/blocked — prefs just won't stick
      }
    } else {
      void fetch(KV_URL, {
        method: 'PUT',
        // Cribl stores an application/json body as the text "[object Object]"; text/plain is kept as sent.
        headers: { 'content-type': 'text/plain' },
        body: data,
      })
        .then((res) => {
          if (res.ok) recordExists = true;
        })
        .catch(() => {});
    }
  }, SAVE_DEBOUNCE_MS);
}

/**
 * useState backed by a persisted pref. Starts at the cached/fallback value,
 * upgrades once prefs finish loading, and persists on every set.
 */
export function usePref<K extends keyof Prefs>(
  key: K,
  fallback: NonNullable<Prefs[K]>,
): [NonNullable<Prefs[K]>, (v: NonNullable<Prefs[K]>) => void] {
  const [val, setVal] = useState<NonNullable<Prefs[K]>>(cache[key] ?? fallback);

  useEffect(() => {
    let alive = true;
    void loadPrefs().then((p) => {
      if (alive && p[key] != null) setVal(p[key] as NonNullable<Prefs[K]>);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  const set = useCallback(
    (v: NonNullable<Prefs[K]>) => {
      setVal(v);
      savePrefs({ [key]: v });
    },
    [key],
  );

  return [val, set];
}
