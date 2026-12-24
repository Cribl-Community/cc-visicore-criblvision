/** Host rows read back from one coverage search; more would make the counts partial. */
export const MAX_HOST_ROWS = 200_000;

export interface CsvHostRow {
  host: string;
  group?: string;
  category?: string;
}

export interface ParsedCoverageCsv {
  headers?: string[];
  records?: string[][];
  rows: CsvHostRow[];
  hasGroup: boolean;
  hasCategory: boolean;
}

export interface ExpectedHost extends CsvHostRow {
  host: string;
  source?: string[];
}

export interface NormalizedExpected {
  headers?: string[];
  rows: ExpectedHost[];
  sourceRows: number;
  emptyHostRows: number;
  duplicateRows: number;
  duplicateKeyCount: number;
  duplicateKeys: string[];
  duplicateConflictCount: number;
  duplicateConflicts: string[];
  unknownGroupCount: number;
  unknownGroups: string[];
  hasGroup: boolean;
  hasCategory: boolean;
}

export interface CoverageSearchRow {
  host?: unknown;
  f?: unknown;
  e?: unknown;
  rows?: unknown;
  spellings?: unknown;
  group?: unknown;
  category?: unknown;
}

export type BreakdownSplit = 'group' | 'category' | 'group_category';

export interface BreakdownRow {
  group?: string;
  category?: string;
  expected: number;
  found: number;
  missing: number;
}

export interface CoverageSummary {
  expected: number;
  found: number;
  expectedRows: ExpectedHost[];
  foundHosts: Set<string>;
  hasGroup: boolean;
  hasCategory: boolean;
  missingHosts: ExpectedHost[];
  unexpectedCount: number;
  unexpectedHosts: { host: string; rows: number }[];
  searchRows: number;
  distinctHosts: number;
  multiSpellingCount: number;
  multiSpellings: string[];
}

function csvRecords(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let rowStarted = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field.length === 0) {
      quoted = true;
      rowStarted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
      rowStarted = true;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      if (rowStarted) {
        row.push(field);
        records.push(row);
      }
      row = [];
      field = '';
      rowStarted = false;
    } else {
      field += char;
      rowStarted = true;
    }
  }

  if (quoted) throw new Error('CSV contains an unterminated quoted field.');
  if (rowStarted) {
    row.push(field);
    records.push(row);
  }
  return records;
}

export function hostKey(value: unknown): string {
  const valueText = String(value ?? '').trim();
  if (!valueText) return '';
  if (/^\d+(\.\d+){3}$/.test(valueText)) return valueText.toUpperCase();
  return (valueText.split('.', 1)[0] ?? '').toUpperCase();
}

export function parseCsv(text: string): ParsedCoverageCsv {
  const records = csvRecords(text);
  if (records.length === 0) throw new Error('CSV is empty. Expected headers: host,group,category.');

  const rawHeaders = records[0].map((header) => header.trim().replace(/^\uFEFF/, ''));
  const headers = rawHeaders.map((header) => header.toLowerCase());
  const hostIndex = headers.indexOf('host');
  if (hostIndex < 0) throw new Error('Missing required host header. Expected headers: host,group,category.');

  const groupIndex = headers.indexOf('group');
  const categoryIndex = headers.indexOf('category');
  const dataRecords = records.slice(1);
  const rows = dataRecords.map((record) => {
    const value = (index: number) => (index < 0 ? '' : (record[index] ?? '').trim());
    const host = value(hostIndex);
    const group = value(groupIndex);
    const category = value(categoryIndex);
    return {
      host,
      ...(groupIndex >= 0 ? { group } : {}),
      ...(categoryIndex >= 0 ? { category: category.toUpperCase() } : {}),
    };
  });

  return { headers: rawHeaders, records: dataRecords, rows, hasGroup: groupIndex >= 0, hasCategory: categoryIndex >= 0 };
}

export function normalizeExpected(parsed: ParsedCoverageCsv, groupIds: string[] = []): NormalizedExpected {
  const groupByKey = new Map(groupIds.map((id) => [id.toLowerCase(), id]));
  const firstByHost = new Map<string, ExpectedHost>();
  const duplicateKeys = new Set<string>();
  const duplicateConflicts = new Set<string>();
  const unknownGroups = new Map<string, string>();
  const rows: ExpectedHost[] = [];
  let emptyHostRows = 0;
  let duplicateRows = 0;

  for (let index = 0; index < parsed.rows.length; index++) {
    const source = parsed.rows[index];
    const host = hostKey(source.host);
    if (!host) {
      emptyHostRows++;
      continue;
    }

    const rawGroup = source.group?.trim() ?? '';
    const group = rawGroup ? (groupByKey.get(rawGroup.toLowerCase()) ?? rawGroup) : '';
    const category = source.category?.trim().toUpperCase() ?? '';
    if (parsed.hasGroup && rawGroup && !groupByKey.has(rawGroup.toLowerCase())) {
      unknownGroups.set(rawGroup.toLowerCase(), rawGroup);
    }

    const record = parsed.records?.[index];
    const normalized: ExpectedHost = {
      host,
      ...(parsed.hasGroup ? { group } : {}),
      ...(parsed.hasCategory ? { category } : {}),
      ...(record ? { source: record } : {}),
    };
    const first = firstByHost.get(host);
    if (!first) {
      firstByHost.set(host, normalized);
      rows.push(normalized);
      continue;
    }

    duplicateRows++;
    duplicateKeys.add(host);
    if ((first.group ?? '') !== group || (first.category ?? '') !== category) duplicateConflicts.add(host);
  }

  return {
    ...(parsed.headers ? { headers: parsed.headers } : {}),
    rows,
    sourceRows: parsed.rows.length,
    emptyHostRows,
    duplicateRows,
    duplicateKeyCount: duplicateKeys.size,
    duplicateKeys: Array.from(duplicateKeys).slice(0, 500),
    duplicateConflictCount: duplicateConflicts.size,
    duplicateConflicts: Array.from(duplicateConflicts).slice(0, 500),
    unknownGroupCount: unknownGroups.size,
    unknownGroups: Array.from(unknownGroups.values()).slice(0, 500),
    hasGroup: parsed.hasGroup,
    hasCategory: parsed.hasCategory,
  };
}

export function coverageChunkNumber(id: string): number {
  const match = /^criblvision_coverage_(\d+)(?:\.csv)?$/.exec(id);
  return match ? Number(match[1]) : 0;
}

export function storedChunkCount(lookupIds: string[]): number {
  return lookupIds.reduce((max, id) => Math.max(max, coverageChunkNumber(id)), 0);
}

export function chunk<T>(rows: T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error('Chunk size must be a positive integer.');
  const chunks: T[][] = [];
  for (let start = 0; start < rows.length; start += size) chunks.push(rows.slice(start, start + size));
  return chunks;
}

function csvCell(value: string): string {
  if (!/[",\r\n]/.test(value)) return value;
  return '"' + value.replace(/"/g, '""') + '"';
}

export function toLookupCsv(rows: ExpectedHost[]): string {
  const lines = ['host,group,category'];
  for (const row of rows) {
    lines.push(
      [row.host, row.group ?? '', row.category ?? '']
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n') + '\n';
}

/** Columns added after the uploaded ones. */
export interface ExtraColumns {
  headers: string[];
  cells: (row: ExpectedHost) => string[];
}

export function toMissingCsv(rows: ExpectedHost[], headers?: string[], extra?: ExtraColumns): string {
  const uploaded = headers?.length ? headers : ['host', 'group', 'category'];
  const lines = [[...uploaded, ...(extra?.headers ?? [])].map(csvCell).join(',')];
  for (const row of rows) {
    const cells = [...(row.source ?? [row.host, row.group ?? '', row.category ?? ''])];
    if (extra) {
      // A short row still lines up with the added headers.
      while (cells.length < uploaded.length) cells.push('');
      cells.push(...extra.cells(row));
    }
    lines.push(cells.map(csvCell).join(','));
  }
  return lines.join('\n') + '\n';
}

/** Each host's latest check-in time in ms. A host can have several nodes, such as after a reinstall. */
export function latestCheckIns(nodes: { name: string; lastMsgTime?: number }[]): Map<string, number> {
  const latest = new Map<string, number>();
  for (const { name, lastMsgTime } of nodes) {
    const host = hostKey(name);
    if (host && lastMsgTime) latest.set(host, Math.max(latest.get(host) ?? 0, lastMsgTime));
  }
  return latest;
}

/** The hosts whose latest check-in is before `since`, and the hosts with no check-in at all. */
export function notSeenSince(rows: ExpectedHost[], checkIns: Map<string, number>, since: number): ExpectedHost[] {
  return rows.filter((row) => (checkIns.get(row.host) ?? 0) < since);
}

export function buildCoverageQuery(userQuery: string, hostField: string, chunkCount: number): string {
  const query = userQuery.trim().replace(/;+\s*$/, '');
  if (!query) throw new Error('Enter a validation query before running coverage.');
  if (/^let\b/i.test(query)) throw new Error('Start the validation query with its dataset or search expression, not a let statement.');

  const field = hostField.trim() || 'host';
  if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(field)) {
    throw new Error('Host field must be a field name such as host or source.host.');
  }
  if (!Number.isInteger(chunkCount) || chunkCount < 1) throw new Error('Upload at least one expected host before running coverage.');

  const head =
    'set max_results_per_search=' +
    MAX_HOST_ROWS +
    ';\n' +
    query +
    '\n| extend h=trim(@"\\s+", tostring(' +
    field +
    ')) | extend host=toupper(iff(h matches regex @"^\\d+(\\.\\d+){3}$", h, extract(@"^([^.]+)", 1, h))) | where isnotempty(host) | summarize rows=count(), spellings=dcount(h) by host | extend f=1, e=0';
  const unions = Array.from({ length: chunkCount }, (_, index) => {
    const name = 'criblvision_coverage_' + (index + 1);
    return '| union (dataset="$vt_lookups" lookupFile="' + name + '" | extend e=1, f=0, rows=0, spellings=0)';
  });
  return [
    head,
    ...unions,
    '| summarize f=max(f), e=max(e), rows=sum(rows), spellings=max(spellings), group=max(group), category=max(category) by host',
  ].join('\n');
}

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

export function summarize(searchRows: CoverageSearchRow[], expected: NormalizedExpected | null): CoverageSummary {
  if (!expected) {
    const firstByHost = new Map<string, ExpectedHost>();
    for (const row of searchRows) {
      if (numberValue(row.e) < 1) continue;
      const host = hostKey(row.host);
      if (!host || firstByHost.has(host)) continue;
      const expectedRow: ExpectedHost = { host };
      if (typeof row.group === 'string') expectedRow.group = row.group;
      if (typeof row.category === 'string') expectedRow.category = row.category;
      firstByHost.set(host, expectedRow);
    }
    const rows = Array.from(firstByHost.values());
    expected = {
      rows,
      sourceRows: rows.length,
      emptyHostRows: 0,
      duplicateRows: 0,
      duplicateKeyCount: 0,
      duplicateKeys: [],
      duplicateConflictCount: 0,
      duplicateConflicts: [],
      unknownGroupCount: 0,
      unknownGroups: [],
      hasGroup: rows.some((row) => typeof row.group === 'string' && row.group.trim().length > 0),
      hasCategory: rows.some((row) => typeof row.category === 'string' && row.category.trim().length > 0),
    };
  }
  const expectedHosts = new Map(expected.rows.map((row) => [row.host, row]));
  const found = new Map<string, { rows: number; spellings: number }>();

  for (const row of searchRows) {
    const host = hostKey(row.host);
    if (!host || numberValue(row.f) < 1) continue;
    const current = found.get(host) ?? { rows: 0, spellings: 0 };
    current.rows += numberValue(row.rows);
    current.spellings = Math.max(current.spellings, numberValue(row.spellings));
    found.set(host, current);
  }
  // Cribl Search returns only part of the stored list when the search matches nothing, so its counts can't be used.
  if (found.size === 0) {
    throw new Error('The search found no hosts. Check the search, the host field and the time range, then run again.');
  }

  const missingHosts = expected.rows.filter((row) => !found.has(row.host));
  const unexpectedHosts = Array.from(found.entries())
    .filter(([host]) => !expectedHosts.has(host))
    .map(([host, value]) => ({ host, rows: value.rows }));
  const multiSpellings = Array.from(found.entries())
    .filter(([, value]) => value.spellings > 1)
    .map(([host]) => host);

  return {
    expected: expected.rows.length,
    found: expected.rows.length - missingHosts.length,
    expectedRows: expected.rows,
    foundHosts: new Set(found.keys()),
    hasGroup: expected.hasGroup,
    hasCategory: expected.hasCategory,
    missingHosts,
    unexpectedCount: unexpectedHosts.length,
    unexpectedHosts: unexpectedHosts.slice(0, 500),
    searchRows: Array.from(found.values()).reduce((total, value) => total + value.rows, 0),
    distinctHosts: found.size,
    multiSpellingCount: multiSpellings.length,
    multiSpellings: multiSpellings.slice(0, 500),
  };
}

export function breakdown(
  rows: ExpectedHost[],
  foundHosts: Set<string>,
  split: BreakdownSplit,
): BreakdownRow[] {
  const counts = new Map<string, BreakdownRow>();
  const useGroup = split === 'group' || split === 'group_category';
  const useCategory = split === 'category' || split === 'group_category';

  for (const row of rows) {
    const group = useGroup ? row.group || '(blank)' : '';
    const category = useCategory ? row.category || '(blank)' : '';
    const key = group + '\0' + category;
    let entry = counts.get(key);
    if (!entry) {
      entry = {
        ...(useGroup ? { group } : {}),
        ...(useCategory ? { category } : {}),
        expected: 0,
        found: 0,
        missing: 0,
      };
      counts.set(key, entry);
    }
    entry.expected++;
    if (foundHosts.has(row.host)) entry.found++;
    else entry.missing++;
  }

  return Array.from(counts.values()).sort(
    (a, b) =>
      b.missing - a.missing ||
      (a.group ?? '').localeCompare(b.group ?? '') ||
      (a.category ?? '').localeCompare(b.category ?? ''),
  );
}
