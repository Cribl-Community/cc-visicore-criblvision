// Worker and Edge Nodes, read so the cost stays small however many nodes the
// Leader manages: counts come from the Leader, and node records only ever
// arrive as a bounded page. Nothing here asks for the whole node list.

import type { Group, WorkerNode } from './types';
import { IS_DEMO, demoWorkers, fetchNodeCount, fetchNodes, type NodePage } from './client';
import { nodeHealthy } from '../lib/fleet';

/** Which nodes to count or list. Every part given must match. */
export interface NodeQuery {
  /** Only this group. */
  group?: string;
  /** Only these groups. */
  groups?: string[];
  /** Healthy = connected and reporting healthy; down = everything else. */
  health?: 'healthy' | 'down';
  /** Hostname or node id contains this text, ignoring case. */
  search?: string;
  /** Leave out nodes running any of these Cribl versions ('' = version unknown). */
  exceptVersions?: string[];
}

/** The app's group selection as a node query: one group, or every node. */
export function nodeScope(group: string): NodeQuery {
  return group === 'all' ? {} : { group };
}

function nodeName(w: WorkerNode): string {
  return (w.info.hostname || w.id).toLowerCase();
}

function nodeVersion(w: WorkerNode): string {
  return w.info.cribl?.version || '';
}

// The Leader evaluates these as JavaScript against each node, so they must say
// exactly what matches() below says. User text only ever enters as a quoted
// string literal.
const HEALTHY_EXP = '(status==="healthy" && !disconnected)';
const NAME_EXP = '(info.hostname || id).toLowerCase()';
const SEARCH_EXP = '((info.hostname || "") + " " + id).toLowerCase()';
const VERSION_EXP = '((info.cribl && info.cribl.version) || "")';

/** The query as a Leader filter expression; '' when it matches every node. */
export function toFilterExp(q: NodeQuery): string {
  const parts: string[] = [];
  if (q.group !== undefined) parts.push(`group===${JSON.stringify(q.group)}`);
  if (q.groups) parts.push(`${JSON.stringify(q.groups)}.includes(group)`);
  if (q.health) parts.push(q.health === 'healthy' ? HEALTHY_EXP : `!${HEALTHY_EXP}`);
  if (q.search) parts.push(`${SEARCH_EXP}.includes(${JSON.stringify(q.search.toLowerCase())})`);
  if (q.exceptVersions?.length) parts.push(`!${JSON.stringify(q.exceptVersions)}.includes(${VERSION_EXP})`);
  return parts.join(' && ');
}

/** The same test as toFilterExp, run here; demo mode has no Leader to ask. */
export function matches(q: NodeQuery, w: WorkerNode): boolean {
  if (q.group !== undefined && w.group !== q.group) return false;
  if (q.groups && !q.groups.includes(w.group)) return false;
  if (q.health && nodeHealthy(w) !== (q.health === 'healthy')) return false;
  if (q.search && !`${w.info.hostname || ''} ${w.id}`.toLowerCase().includes(q.search.toLowerCase())) return false;
  if (q.exceptVersions?.length && q.exceptVersions.includes(nodeVersion(w))) return false;
  return true;
}

function byName(a: WorkerNode, b: WorkerNode): number {
  const x = nodeName(a);
  const y = nodeName(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** How many nodes match. */
export async function countNodes(q: NodeQuery): Promise<number> {
  if (IS_DEMO) return (await demoWorkers()).filter((w) => matches(q, w)).length;
  return fetchNodeCount(toFilterExp(q));
}

/** One page of the nodes that match, optionally in hostname order. */
export async function listNodes(
  q: NodeQuery,
  page: { limit: number; offset?: number; sorted?: boolean },
): Promise<NodePage> {
  if (IS_DEMO) {
    const all = (await demoWorkers()).filter((w) => matches(q, w));
    if (page.sorted) all.sort(byName);
    const from = page.offset ?? 0;
    return { items: all.slice(from, from + Math.max(1, page.limit)), total: all.length };
  }
  return fetchNodes(toFilterExp(q), {
    limit: page.limit,
    offset: page.offset,
    sortExp: page.sorted ? NAME_EXP : undefined,
  });
}

export interface NodeCounts {
  total: number;
  healthy: number;
}

/** Node totals for the app's group selection, counted on the Leader. */
export async function getNodeCounts(group: string): Promise<NodeCounts> {
  const [total, healthy] = await Promise.all([
    countNodes(nodeScope(group)),
    countNodes({ ...nodeScope(group), health: 'healthy' }),
  ]);
  // Two requests, so a node changing state between them can't put healthy above the total.
  return { total, healthy: Math.min(healthy, total) };
}

/** One page of the selection's nodes in hostname order, narrowed by a search. */
export function getNodePage(group: string, search: string, offset: number, limit: number): Promise<NodePage> {
  return listNodes({ ...nodeScope(group), search: search || undefined }, { limit, offset, sorted: true });
}

// ---------------------------------------------------------------------------
// Nodes per group, for the host map
// ---------------------------------------------------------------------------

/** A group with at most this many nodes is loaded and drawn in full. */
export const FULL_GROUP_MAX = 48;
/** For a larger group, how many of its down nodes are loaded and drawn. */
export const DOWN_SAMPLE = 24;

// Limits for each half of the map (Worker Groups, Edge Fleets), so a refresh
// costs about the same on 50 nodes or 50,000: how many nodes are loaded for
// groups drawn in full, and how many larger groups have their down nodes loaded.
const FULL_NODES_PER_KIND = 300;
const SAMPLED_GROUPS_PER_KIND = 25;
// One request loads several small groups, up to this many nodes and groups.
const BATCH_NODES = 240;
const BATCH_GROUPS = 25;
// Room for nodes that joined since the groups were counted.
const BATCH_SLACK = 20;

export interface GroupNodes {
  /** Nodes in the group. */
  total: number;
  /** Nodes that are unhealthy or disconnected. */
  down: number;
  /**
   * Every node, down ones first, when `nodes.length === total`. For a group
   * too large to draw: only its first few down nodes.
   */
  nodes: WorkerNode[];
  /** The group's nodes could not be loaded, so its node health is unknown. */
  failed?: boolean;
}

export interface FleetNodes {
  /** The groups that were loaded, by id. */
  loaded: Map<string, GroupNodes>;
  /**
   * Groups that have nodes but were left out to keep the load bounded, with
   * the Leader's node count for each (undefined when it doesn't report one).
   * A group in neither map has no nodes.
   */
  skipped: Map<string, number | undefined>;
}

function downFirst(nodes: WorkerNode[]): WorkerNode[] {
  return [...nodes].sort((a, b) => Number(nodeHealthy(a)) - Number(nodeHealthy(b)) || byName(a, b));
}

/** A group whose every node is in hand. */
function wholeGroup(nodes: WorkerNode[]): GroupNodes {
  const down = nodes.filter((w) => !nodeHealthy(w));
  // Larger than expected: keep the same shape as any other large group.
  if (nodes.length > FULL_GROUP_MAX) {
    return { total: nodes.length, down: down.length, nodes: downFirst(down).slice(0, DOWN_SAMPLE) };
  }
  return { total: nodes.length, down: down.length, nodes: downFirst(nodes) };
}

/**
 * A large group of known size: one request for its down nodes and their count.
 * Unsorted, so the Leader filters the group once and never sorts thousands of nodes.
 */
async function loadLargeGroup(id: string, total: number): Promise<GroupNodes> {
  const down = await listNodes({ group: id, health: 'down' }, { limit: DOWN_SAMPLE });
  return { total: Math.max(total, down.total), down: down.total, nodes: downFirst(down.items) };
}

/** A group of unknown size: its first nodes say whether it is small enough to draw in full. */
async function loadGroup(id: string): Promise<GroupNodes> {
  const first = await listNodes({ group: id }, { limit: FULL_GROUP_MAX });
  if (first.total <= first.items.length) return wholeGroup(first.items);
  return loadLargeGroup(id, first.total);
}

function couldNotLoad(g: Group): GroupNodes {
  return { total: g.workerCount ?? 0, down: 0, nodes: [], failed: true };
}

/** Several small groups in one request. */
async function loadSmallGroups(batch: Group[]): Promise<[string, GroupNodes][]> {
  const expected = batch.reduce((sum, g) => sum + (g.workerCount ?? 0), 0);
  let page: NodePage;
  try {
    page = await listNodes({ groups: batch.map((g) => g.id) }, { limit: expected + BATCH_SLACK });
  } catch {
    return batch.map((g) => [g.id, couldNotLoad(g)]);
  }
  // More nodes than the Leader counted for these groups: load them one at a time.
  if (page.total > page.items.length) {
    return Promise.all(
      batch.map(async (g): Promise<[string, GroupNodes]> => [g.id, await loadGroup(g.id).catch(() => couldNotLoad(g))]),
    );
  }
  const byGroup = new Map<string, WorkerNode[]>();
  for (const w of page.items) byGroup.set(w.group, [...(byGroup.get(w.group) ?? []), w]);
  return batch.map((g) => [g.id, wholeGroup(byGroup.get(g.id) ?? [])]);
}

/**
 * Node health for the host map: how many nodes each group has and how many
 * are down, plus the node records worth drawing. Small groups are loaded in
 * full, a few to a request. A large group costs one request, for its down
 * nodes. Past the per-kind limits, groups are reported as skipped.
 *
 * `groups` carry the Leader's node count (workerCount), which decides how each
 * group is loaded. Where the Leader doesn't report it, a group's first page
 * of nodes does.
 */
export async function getFleetNodes(groups: Group[]): Promise<FleetNodes> {
  const small: Group[] = [];
  const large: Group[] = [];
  const skipped = new Map<string, number | undefined>();

  for (const isEdge of [false, true]) {
    const withNodes = groups.filter((g) => (g.type === 'edge') === isEdge && g.workerCount !== 0);
    const size = (g: Group) => g.workerCount ?? Infinity;
    // Smallest first, so the node budget covers as many groups as it can.
    let budget = FULL_NODES_PER_KIND;
    const rest: Group[] = [];
    for (const g of [...withNodes].sort((a, b) => size(a) - size(b))) {
      if (size(g) <= FULL_GROUP_MAX && size(g) <= budget) {
        small.push(g);
        budget -= size(g);
      } else rest.push(g);
    }
    // Of the others, the largest: they hold the most nodes.
    rest.sort((a, b) => (b.workerCount ?? -1) - (a.workerCount ?? -1) || a.id.localeCompare(b.id));
    large.push(...rest.slice(0, SAMPLED_GROUPS_PER_KIND));
    for (const g of rest.slice(SAMPLED_GROUPS_PER_KIND)) skipped.set(g.id, g.workerCount);
  }

  const batches: Group[][] = [];
  let batchNodes = 0;
  for (const g of small) {
    const last = batches[batches.length - 1];
    const n = g.workerCount ?? 0;
    if (!last || last.length >= BATCH_GROUPS || batchNodes + n > BATCH_NODES) {
      batches.push([g]);
      batchNodes = n;
    } else {
      last.push(g);
      batchNodes += n;
    }
  }

  // A large group's size comes from the Leader's per-group count, which saves
  // a request per group. One count of the same groups' nodes checks that the
  // two agree; if they don't, each group's size is read from its own nodes.
  const counted = large.filter((g) => g.workerCount !== undefined);
  let countsAgree = false;
  if (counted.length > 0) {
    const expected = counted.reduce((sum, g) => sum + (g.workerCount ?? 0), 0);
    const actual = await countNodes({ groups: counted.map((g) => g.id) }).catch(() => null);
    countsAgree = actual !== null && Math.abs(actual - expected) <= Math.max(5, actual * 0.02);
  }

  const [smallLoaded, largeLoaded] = await Promise.all([
    Promise.all(batches.map(loadSmallGroups)),
    Promise.all(
      large.map(async (g): Promise<[string, GroupNodes]> => {
        const load =
          countsAgree && g.workerCount !== undefined ? loadLargeGroup(g.id, g.workerCount) : loadGroup(g.id);
        return [g.id, await load.catch(() => couldNotLoad(g))];
      }),
    ),
  ]);
  return { loaded: new Map([...smallLoaded.flat(), ...largeLoaded]), skipped };
}

/** True when every node of every group is loaded: nothing skipped, sampled or failed. */
export function fleetIsWhole(fleet: FleetNodes): boolean {
  if (fleet.skipped.size > 0) return false;
  for (const g of fleet.loaded.values()) if (g.failed || g.nodes.length !== g.total) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Cribl versions in use
// ---------------------------------------------------------------------------

/** Past this many versions the search stops and the answer is marked incomplete. */
const MAX_VERSIONS = 8;

export interface VersionSet {
  versions: string[];
  /** There are more versions than were looked for. */
  more: boolean;
}

/**
 * The distinct Cribl versions the matching nodes run, found without listing
 * the nodes: ask for one node that runs none of the versions found so far,
 * until there is none. One request per version, plus one. `present` are
 * versions already known to be in use, which saves their requests.
 */
export async function getVersions(q: NodeQuery, present: string[] = []): Promise<VersionSet> {
  const found = [...new Set(present)];
  for (let i = 0; i <= MAX_VERSIONS; i++) {
    const page = await listNodes({ ...q, exceptVersions: found }, { limit: 1 });
    const next = page.items[0];
    if (page.total === 0 || !next) return { versions: found.filter(Boolean), more: page.total > 0 };
    const version = nodeVersion(next);
    // The Leader returned a node it was asked to leave out: stop, don't loop.
    if (found.includes(version)) break;
    found.push(version);
  }
  return { versions: found.filter(Boolean), more: true };
}

export interface FleetVersions {
  /** Versions in each loaded group, by group id. */
  byGroup: Map<string, VersionSet>;
  /** Versions across the whole selection. */
  all: VersionSet;
}

/**
 * Versions per loaded group and across the selection. A group loaded in full
 * is read from its nodes; a sampled group is asked for, starting from the
 * versions its loaded nodes already show.
 */
export async function getFleetVersions(group: string, fleet: FleetNodes): Promise<FleetVersions> {
  const entries = await Promise.all(
    [...fleet.loaded].map(async ([id, g]): Promise<[string, VersionSet]> => {
      const seen = [...new Set(g.nodes.map(nodeVersion))];
      if (g.failed) return [id, { versions: seen.filter(Boolean), more: true }];
      if (g.nodes.length === g.total) return [id, { versions: seen.filter(Boolean), more: false }];
      return [id, await getVersions({ group: id }, seen).catch(() => ({ versions: seen.filter(Boolean), more: true }))];
    }),
  );
  const byGroup = new Map(entries);
  const union = [...new Set(entries.flatMap(([, v]) => v.versions))];
  const partial = entries.some(([, v]) => v.more);
  // With groups skipped, the loaded ones don't speak for the whole selection.
  const all =
    fleet.skipped.size > 0
      ? await getVersions(nodeScope(group), union).catch(() => ({ versions: union, more: true }))
      : { versions: union, more: partial };
  return { byGroup, all };
}
