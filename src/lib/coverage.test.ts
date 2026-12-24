import assert from 'node:assert/strict';
import test from 'node:test';
import {
  breakdown,
  buildCoverageQuery,
  chunk,
  hostKey,
  latestCheckIns,
  normalizeExpected,
  parseCsv,
  storedChunkCount,
  summarize,
  toLookupCsv,
  toMissingCsv,
} from './coverage.ts';

test('host keys normalize short names and preserve IPv4 addresses', () => {
  assert.equal(hostKey('ws01.corp.example.com'), 'WS01');
  assert.equal(hostKey('  ws01 '), 'WS01');
  assert.equal(hostKey('10.1.2.3'), '10.1.2.3');
});

test('CSV parsing handles a BOM, mixed-case headers, and quoted commas', () => {
  const parsed = parseCsv('\uFEFF Host , GROUP ,Category,ignored\nWS01,ws-fleet-a,"web, edge",x');
  assert.equal(parsed.hasGroup, true);
  assert.equal(parsed.hasCategory, true);
  assert.deepEqual(parsed.rows[0], { host: 'WS01', group: 'ws-fleet-a', category: 'WEB, EDGE' });
});

test('CSV parsing reports the expected headers when host is missing', () => {
  assert.throws(() => parseCsv('name,group\nWS01,A'), /host,group,category/);
});

test('duplicate host keys keep the first row and flag conflicting group or category', () => {
  const parsed = parseCsv('host,group,category\nWS01,WS-FLEET-A,WEB\nws01.corp.example,WS-FLEET-B,API');
  const expected = normalizeExpected(parsed, ['WS-FLEET-A', 'WS-FLEET-B']);
  assert.equal(expected.rows.length, 1);
  assert.equal(expected.duplicateRows, 1);
  assert.deepEqual(expected.duplicateKeys, ['WS01']);
  assert.deepEqual(expected.duplicateConflicts, ['WS01']);
});

test('group and category columns are optional, and rows without a host are counted', () => {
  const expected = normalizeExpected(parseCsv('host,note\n,no host\nWS01,ok'));
  assert.equal(expected.sourceRows, 2);
  assert.equal(expected.emptyHostRows, 1);
  assert.equal(expected.hasGroup, false);
  assert.equal(expected.hasCategory, false);
  assert.equal(toLookupCsv(expected.rows), 'host,group,category\nWS01,,\n');
});

test('chunk splits 85,000 rows into three chunks', () => {
  const chunks = chunk(Array.from({ length: 85_000 }, (_, index) => index), 40_000);
  assert.deepEqual(chunks.map((part) => part.length), [40_000, 40_000, 5_000]);
});

test('coverage query unions one Search lookup per chunk', () => {
  const query = buildCoverageQuery('dataset="demo_events"', 'host', 2);
  assert.equal((query.match(/\| union/g) ?? []).length, 2);
  assert.match(query, /lookupFile="criblvision_coverage_1"/);
  assert.match(query, /lookupFile="criblvision_coverage_2"/);
  assert.match(query, /dataset="\$vt_lookups"/);
  assert.match(buildCoverageQuery('dataset="demo_events" // comment', 'host', 1), /^\| extend h=/m);
});

test('summary reports found, missing, unexpected, and multi-spelling hosts', () => {
  const expected = normalizeExpected(
    parseCsv('host,group,category\nHOST0001,WS-FLEET-A,WEB\nHOST0002,WS-FLEET-A,API'),
    ['WS-FLEET-A'],
  );
  const result = summarize(
    [
      { host: 'HOST0001', f: 1, rows: 7, spellings: 2 },
      { host: 'HOST0002', f: 0, rows: 0, spellings: 0 },
      { host: 'HOST0009', f: 1, rows: 3, spellings: 1 },
    ],
    expected,
  );
  assert.equal(result.expected, 2);
  assert.equal(result.found, 1);
  assert.equal(result.missingHosts[0].host, 'HOST0002');
  assert.equal(result.unexpectedCount, 1);
  assert.equal(result.unexpectedHosts[0].host, 'HOST0009');
  assert.equal(result.searchRows, 10);
  assert.equal(result.distinctHosts, 2);
  assert.deepEqual(result.multiSpellings, ['HOST0001']);
});

test('summary rebuilds the expected list from stored lookup rows', () => {
  const result = summarize(
    [
      { host: 'A', e: 1, f: 1, rows: 3, spellings: 1, category: 'X' },
      { host: 'B', e: 1, f: 0, category: 'X' },
      { host: 'C', e: 0, f: 1, rows: 1, spellings: 1 },
    ],
    null,
  );
  assert.equal(result.expected, 2);
  assert.equal(result.found, 1);
  assert.equal(result.missingHosts[0].host, 'B');
  assert.equal(result.unexpectedCount, 1);
});

test('breakdown splits by group, category or both, with the most missing first', () => {
  const { rows } = normalizeExpected(
    parseCsv('host,group,category\nH1,GROUP-A,WEB\nH2,GROUP-A,API\nH3,GROUP-B,WEB\nH4,GROUP-B,WEB\nH5,GROUP-B,API'),
  );
  const found = new Set(['H1', 'H3']);
  assert.deepEqual(breakdown(rows, found, 'group'), [
    { group: 'GROUP-B', expected: 3, found: 1, missing: 2 },
    { group: 'GROUP-A', expected: 2, found: 1, missing: 1 },
  ]);
  assert.deepEqual(breakdown(rows, found, 'category'), [
    { category: 'API', expected: 2, found: 0, missing: 2 },
    { category: 'WEB', expected: 3, found: 2, missing: 1 },
  ]);
  assert.deepEqual(breakdown(rows, found, 'group_category'), [
    { group: 'GROUP-A', category: 'API', expected: 1, found: 0, missing: 1 },
    { group: 'GROUP-B', category: 'API', expected: 1, found: 0, missing: 1 },
    { group: 'GROUP-B', category: 'WEB', expected: 2, found: 1, missing: 1 },
    { group: 'GROUP-A', category: 'WEB', expected: 1, found: 1, missing: 0 },
  ]);
});

test('missing host CSV export round-trips original headers and records while lookup CSV stays normalized', () => {
  const csv = [
    ' Owner ,Host,GROUP,Category',
    'Team A,host0001.corp.example,ws-fleet-a,"web, edge"',
    'Team B,HOST0002,ws-fleet-a,api',
    'Team C,HOST0001,ws-fleet-b,db',
  ].join('\n');
  const expected = normalizeExpected(parseCsv(csv), ['WS-FLEET-A', 'WS-FLEET-B']);
  const result = summarize([{ host: 'HOST0002', f: 1, rows: 1, spellings: 1 }], expected);

  assert.equal(
    toMissingCsv(result.missingHosts, expected.headers),
    'Owner,Host,GROUP,Category\nTeam A,host0001.corp.example,ws-fleet-a,"web, edge"\n',
  );
  assert.equal(
    toLookupCsv(expected.rows),
    'host,group,category\nHOST0001,WS-FLEET-A,"WEB, EDGE"\nHOST0002,WS-FLEET-A,API\n',
  );
  assert.equal(
    toMissingCsv([{ host: 'HOST0001', group: 'WS-FLEET-A', category: 'WEB' }]),
    'host,group,category\nHOST0001,WS-FLEET-A,WEB\n',
  );
});

test('stored chunks are counted from Search lookup names', () => {
  assert.equal(storedChunkCount(['hosts.csv', 'my_criblvision_coverage_9.csv', 'criblvision_coverage_x.csv']), 0);
  assert.equal(storedChunkCount(['criblvision_coverage_1.csv', 'hosts.csv', 'criblvision_coverage_2']), 2);
});

test('a search that finds no hosts is an error, not zero coverage', () => {
  // With no hosts found, Cribl Search returns only part of the stored list.
  assert.throws(() => summarize([{ host: 'HOST0001', f: 0, e: 1, rows: 0, spellings: 0 }], null), /found no hosts/);
});

test('the missing hosts CSV shows the latest check-in of each host', () => {
  const checkIns = latestCheckIns([
    { name: 'ws01.corp.example.com', lastMsgTime: Date.UTC(2026, 0, 5) },
    { name: 'WS01', lastMsgTime: Date.UTC(2026, 0, 2) },
  ]);
  assert.equal(
    toMissingCsv([{ host: 'WS01', source: ['ws01'] }, { host: 'WS02', source: ['ws02', 'A'] }], ['host', 'group'], checkIns),
    'host,group,last_check_in\nws01,,2026-01-05\nws02,A,No record\n',
  );
});
