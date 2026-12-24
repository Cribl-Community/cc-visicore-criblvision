import type { Group } from './types';
import { apiGet, fetchNodeCount, fetchNodes, getGroups, IS_DEMO, runSearch } from './client';
import { limitedFetch } from './limiter';
import {
  buildCoverageQuery,
  chunk,
  coverageChunkNumber,
  latestCheckIns,
  MAX_HOST_ROWS,
  storedChunkCount,
  summarize,
  toLookupCsv,
  type CoverageSearchRow,
  type CoverageSummary,
  type ExpectedHost,
  type NormalizedExpected,
} from '../lib/coverage';
import {
  demoCoverageCounts,
  demoCoverageGroups,
  demoCoverageRows,
} from './demo/coverage';

const API_URL = (typeof window !== 'undefined' && window.CRIBL_API_URL) || '';
const LOOKUPS = '/m/default_search/system/lookups';
const CHUNK_ROWS = 40_000;
// Few enough that the host names fit in a request's URL.
const HOSTS_PER_LOOKUP = 100;

export interface GroupCounts {
  deployed: number;
  connected: number;
  active: number;
  /** Nodes whose last heartbeat falls in the run's time range, connected now or not. */
  online: number;
}

export interface CoverageRun {
  groupCounts: Record<string, GroupCounts>;
  totals: GroupCounts;
  summary: CoverageSummary;
}

interface LookupItem {
  id: string;
}

async function checkedJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await limitedFetch(API_URL + path, init);
  if (!response.ok) {
    let detail = '';
    try {
      detail = await response.text();
    } catch {
      detail = '';
    }
    throw new Error(method + ' ' + path + ' returned ' + response.status + (detail ? ': ' + detail : '.'));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function getCoverageGroups(): Promise<Group[]> {
  if (IS_DEMO) return demoCoverageGroups;
  const groups = await getGroups();
  return groups.filter((group) => group.type === 'stream' || group.type === 'edge');
}

export async function uploadExpected(rows: ExpectedHost[]): Promise<number> {
  const chunks = chunk(rows, CHUNK_ROWS);
  if (IS_DEMO) return chunks.length;

  const existing = (await apiGet<{ items?: LookupItem[] }>(LOOKUPS)).items ?? [];
  const existingIds = new Set(existing.map((item) => item.id));

  for (let index = 0; index < chunks.length; index++) {
    const filename = 'criblvision_coverage_' + (index + 1) + '.csv';
    const upload = await limitedFetch(API_URL + LOOKUPS + '?filename=' + encodeURIComponent(filename), {
      method: 'PUT',
      headers: { accept: 'application/json', 'content-type': 'text/csv' },
      body: toLookupCsv(chunks[index]),
    });
    if (!upload.ok) {
      throw new Error('PUT ' + LOOKUPS + ' returned ' + upload.status + ' ' + upload.statusText + '.');
    }

    const fileInfo = (await upload.json()) as { filename?: string };
    if (!fileInfo.filename) throw new Error('Lookup upload did not return a temporary filename.');
    // Search lookup ids keep the .csv extension; queries name them without it.
    const id = filename;
    const path = existingIds.has(id) ? LOOKUPS + '/' + encodeURIComponent(id) : LOOKUPS;
    const method = existingIds.has(id) ? 'PATCH' : 'POST';
    await checkedJson(method, path, { id, fileInfo: { filename: fileInfo.filename } });
    existingIds.add(id);
  }

  const stale = existing
    .filter((item) => coverageChunkNumber(item.id) > chunks.length)
    .map((item) => item.id);
  await Promise.all(stale.map((id) => checkedJson('DELETE', LOOKUPS + '/' + encodeURIComponent(id))));
  return chunks.length;
}

async function storedChunks(): Promise<number> {
  if (IS_DEMO) return 1;
  const items = (await apiGet<{ items?: LookupItem[] }>(LOOKUPS)).items ?? [];
  return storedChunkCount(items.map((item) => item.id));
}

export async function countGroup(group: string, onlineSince: number): Promise<GroupCounts> {
  if (IS_DEMO) return demoCoverageCounts[group] ?? { deployed: 0, connected: 0, active: 0, online: 0 };

  const literal = JSON.stringify(group);
  const base = 'group===' + literal;
  const [deployed, connected, active, online] = await Promise.all([
    fetchNodeCount(base),
    fetchNodeCount(base + ' && !disconnected'),
    fetchNodeCount(base + " && !disconnected && lastMetrics && lastMetrics['total.out_events']>0"),
    fetchNodeCount(base + ' && lastMsgTime>=' + onlineSince),
  ]);
  return { deployed, connected, active, online };
}

export interface CheckIns {
  /** When the Leader was asked, in ms. */
  at: number;
  /** Latest check-in per host, in ms. Hosts the Leader doesn't know are left out. */
  byHost: Map<string, number>;
}

/** Asks the Leader when these hosts last checked in, in any group. */
export async function getCheckIns(hosts: string[]): Promise<CheckIns> {
  const at = Date.now();
  if (IS_DEMO) return { at, byHost: new Map(hosts.map((host) => [host, at - 12 * 86_400_000])) };

  // The same match as hostKey: the short name, or the whole IP address.
  const name = '(info.hostname || id).toUpperCase()';
  const pages = await Promise.all(
    chunk(hosts, HOSTS_PER_LOOKUP).map(async (part) => {
      const list = JSON.stringify(part);
      const page = await fetchNodes(`${list}.includes(${name}) || ${list}.includes(${name}.split(".")[0])`, { limit: 1000 });
      if (page.items.length < page.total) throw new Error('The Leader returned only some of the last check-ins.');
      return page.items;
    }),
  );
  return {
    at,
    byHost: latestCheckIns(pages.flat().map((node) => ({ name: node.info.hostname || node.id, lastMsgTime: node.lastMsgTime }))),
  };
}

/** Stops waiting for `work` as soon as the run is cancelled, even if Cribl never answers. */
export function untilCancelled<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new Error('Coverage run cancelled.'));
    if (signal?.aborted) cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    work.then(resolve, reject);
  });
}

export async function runCoverage(
  expected: NormalizedExpected | null,
  groupIds: string[],
  userQuery: string,
  earliest: string,
  onlineSince: number,
  hostField: string,
  onUploadComplete?: () => void,
  signal?: AbortSignal,
  onGroupCounted?: (counts: GroupCounts) => void,
): Promise<CoverageRun> {
  if (expected && expected.rows.length >= MAX_HOST_ROWS) {
    throw new Error('The expected list has ' + MAX_HOST_ROWS.toLocaleString() + ' or more hosts. Split the list so coverage counts stay exact.');
  }
  const chunkCount = expected ? chunk(expected.rows, CHUNK_ROWS).length : await untilCancelled(storedChunks(), signal);
  if (chunkCount < 1) {
    throw new Error(expected ? 'Upload a CSV with at least one expected host.' : 'No stored list. Choose a CSV with at least one host.');
  }
  const query = IS_DEMO ? '' : buildCoverageQuery(userQuery, hostField, chunkCount);

  const uploadPromise = expected
    ? uploadExpected(expected.rows).then((uploadedChunks) => {
        onUploadComplete?.();
        return uploadedChunks;
      })
    : Promise.resolve(chunkCount);
  const [uploadedChunks, groupPairs] = await Promise.all([
    uploadPromise,
    untilCancelled(
      Promise.all(
        groupIds.map(async (group) => {
          const counts = await countGroup(group, onlineSince);
          onGroupCounted?.(counts);
          return [group, counts] as const;
        }),
      ),
      signal,
    ),
  ]).catch(async (error: unknown) => {
    // Finish saving the list first: a half-saved list would give everyone wrong counts.
    await uploadPromise.catch(() => {});
    throw error;
  });
  if (signal?.aborted) throw new Error('Coverage run cancelled.');
  if (uploadedChunks !== chunkCount) throw new Error('The expected host list was not fully uploaded.');

  const search = IS_DEMO
    ? { rows: demoCoverageRows as CoverageSearchRow[], total: demoCoverageRows.length }
    : await untilCancelled(
        runSearch(query, earliest.trim() || '-24h', { timeoutMs: 900_000, maxRows: MAX_HOST_ROWS, signal }),
        signal,
      );
  // The query caps Search at MAX_HOST_ROWS, so reaching it means hosts may be cut off.
  if (search.rows.length >= MAX_HOST_ROWS) {
    throw new Error('The search returned ' + MAX_HOST_ROWS.toLocaleString() + ' or more hosts. Narrow the search so coverage counts stay exact.');
  }
  if (search.rows.length < search.total) {
    throw new Error(`Only ${search.rows.length.toLocaleString()} of ${search.total.toLocaleString()} search results could be read. Run coverage again.`);
  }
  const summary = summarize(search.rows, expected);
  const totals = groupPairs.reduce<GroupCounts>(
    (acc, [, counts]) => ({
      deployed: acc.deployed + counts.deployed,
      connected: acc.connected + counts.connected,
      active: acc.active + counts.active,
      online: acc.online + counts.online,
    }),
    { deployed: 0, connected: 0, active: 0, online: 0 },
  );
  return { groupCounts: Object.fromEntries(groupPairs), totals, summary };
}
