import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Group } from '../api/types';
import { getCoverageGroups, runCoverage, type CoverageRun } from '../api/coverage';
import { getCurrentUser, IS_DEMO } from '../api/client';
import { demoCoverageCsvText } from '../api/demo/coverage';
import { Card, Pager, StatTile } from '../components/ui';
import {
  breakdown,
  normalizeExpected,
  parseCsv,
  toMissingCsv,
  type BreakdownSplit,
  type ExpectedHost,
  type NormalizedExpected,
  type ParsedCoverageCsv,
} from '../lib/coverage';
import { loadPrefs, savePrefs, type CoveragePrefs } from '../lib/prefs';
import { useApp } from '../state/AppContext';

const MISSING_PAGE_SIZE = 25;

const DEFAULT_SETTINGS: CoveragePrefs = {
  groups: [],
  validationQuery: IS_DEMO ? 'dataset="demo_events"' : 'dataset="default_logs" | summarize by host',
  hostField: 'host',
  chunkCount: 0,
};

function formatCount(value: number): string {
  return value.toLocaleString();
}

function percent(value: number, total: number): string {
  return total ? ((value / total) * 100).toFixed(1) + '%' : '—';
}

function groupLabel(group: Group): string {
  return group.id + (group.isFleet ? ' (fleet)' : group.type === 'edge' ? ' (edge)' : '');
}

function downloadMissingCsv(rows: ExpectedHost[], headers?: string[], fileName = '') {
  const blob = new Blob([toMissingCsv(rows, headers)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName ? fileName.replace(/\.csv$/i, '') + '-missing.csv' : 'coverage-missing-hosts.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function Coverage() {
  const { range } = useApp();
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [settings, setSettings] = useState<CoveragePrefs>(DEFAULT_SETTINGS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [hasSavedCoveragePrefs, setHasSavedCoveragePrefs] = useState(false);
  const [parsed, setParsed] = useState<ParsedCoverageCsv | null>(() =>
    IS_DEMO ? parseCsv(demoCoverageCsvText) : null,
  );
  const [fileName, setFileName] = useState(IS_DEMO ? 'demo-hosts.csv' : '');
  const [fileError, setFileError] = useState<string | null>(null);
  const [runData, setRunData] = useState<CoverageRun | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [groupFilter, setGroupFilter] = useState('');
  const [missingFilter, setMissingFilter] = useState('');
  const [missingPage, setMissingPage] = useState(0);
  const [splitBy, setSplitBy] = useState<BreakdownSplit>('group');
  const groupSetup = useRef(false);
  const demoRunStarted = useRef(false);
  const runAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      runAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void loadPrefs().then((prefs) => {
      if (!alive) return;
      if (prefs.coverage) {
        setSettings({ ...DEFAULT_SETTINGS, ...prefs.coverage });
        setHasSavedCoveragePrefs(true);
      }
      setPrefsLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void getCoverageGroups()
      .then((items) => {
        if (alive) setGroups(items);
      })
      .catch((error: unknown) => {
        if (alive) setGroupsError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (alive) setGroupsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!prefsLoaded || groupsLoading || groupsError || groupSetup.current) return;
    groupSetup.current = true;
    const available = new Set(groups.map((group) => group.id));
    const restored = settings.groups.filter((group) => available.has(group));
    const next: CoveragePrefs = {
      ...settings,
      groups: hasSavedCoveragePrefs ? restored : groups.map((group) => group.id),
      validationQuery: settings.validationQuery || (IS_DEMO ? 'dataset="demo_events"' : 'dataset="default_logs" | summarize by host'),
      hostField: settings.hostField || 'host',
    };
    setSettings(next);
    savePrefs({ coverage: next });
  }, [groups, groupsError, groupsLoading, hasSavedCoveragePrefs, prefsLoaded, settings]);

  const expected = useMemo<NormalizedExpected | null>(() => {
    if (!parsed) return null;
    return normalizeExpected(parsed, groups.map((group) => group.id));
  }, [groups, parsed]);

  function changeSettings(patch: Partial<CoveragePrefs>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    savePrefs({ coverage: next });
    setRunData(null);
    setRunError(null);
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setFileError(null);
    setRunData(null);
    try {
      setParsed(parseCsv(await file.text()));
      setFileName(file.name);
    } catch (error) {
      setParsed(null);
      setFileName('');
      setFileError(error instanceof Error ? error.message : String(error));
    }
  }

  const performRun = useCallback(async (data: NormalizedExpected | null, options: CoveragePrefs, uploadFileName = '') => {
    const controller = new AbortController();
    runAbort.current = controller;
    setBusy(true);
    setRunError(null);
    setRunData(null);
    setMissingPage(0);
    let nextStoredList = options.storedList;
    try {
      const uploadedBy = data ? (await getCurrentUser())?.email : undefined;
      const { groups, validationQuery, hostField, chunkCount } = options;
      const result = await runCoverage(
        data,
        groups,
        validationQuery,
        '-' + range.id,
        hostField,
        chunkCount,
        (uploadedChunkCount) => {
          nextStoredList = {
            fileName: uploadFileName,
            hosts: data?.rows.length ?? 0,
            uploadedAt: Date.now(),
            ...(uploadedBy ? { uploadedBy } : {}),
          };
          const next = { ...options, chunkCount: uploadedChunkCount, storedList: nextStoredList };
          setSettings(next);
          savePrefs({ coverage: next });
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setRunData(result);
      const counts = result.groupCounts;
      const lastRun = {
        at: Date.now(),
        expected: result.summary.expected,
        found: result.summary.found,
        deployed: Object.values(counts).reduce((sum, value) => sum + value.deployed, 0),
        connected: Object.values(counts).reduce((sum, value) => sum + value.connected, 0),
        sending: Object.values(counts).reduce((sum, value) => sum + value.sending, 0),
      };
      const next = {
        ...options,
        chunkCount: result.chunkCount,
        ...(nextStoredList ? { storedList: nextStoredList } : {}),
        lastRun,
      };
      setSettings(next);
      savePrefs({ coverage: next });
    } catch (error) {
      setRunError(error instanceof Error ? error.message : String(error));
    } finally {
      if (runAbort.current === controller) runAbort.current = null;
      setBusy(false);
    }
  }, [range.id]);

  useEffect(() => {
    if (
      !IS_DEMO ||
      !prefsLoaded ||
      groupsLoading ||
      demoRunStarted.current ||
      !expected ||
      expected.rows.length === 0 ||
      settings.groups.length === 0
    ) {
      return;
    }
    demoRunStarted.current = true;
    void performRun(expected, settings, fileName);
  }, [expected, fileName, groupsLoading, performRun, prefsLoaded, settings]);

  const visibleGroups = groups.filter((group) =>
    group.id.toLowerCase().includes(groupFilter.trim().toLowerCase()),
  );
  const summary = runData?.summary;
  const currentExpected = expected;
  const expectedRows = summary?.expectedRows ?? currentExpected?.rows ?? [];
  const hasGroup = summary?.hasGroup ?? currentExpected?.hasGroup ?? false;
  const hasCategory = summary?.hasCategory ?? currentExpected?.hasCategory ?? false;
  const splitOptions: { id: BreakdownSplit; label: string }[] = [];
  if (hasGroup) splitOptions.push({ id: 'group', label: 'Group' });
  if (hasCategory) splitOptions.push({ id: 'category', label: 'Category' });
  if (hasGroup && hasCategory) splitOptions.push({ id: 'group_category', label: 'Group + category' });
  const activeSplit = splitOptions.some((option) => option.id === splitBy)
    ? splitBy
    : (splitOptions[0]?.id ?? null);

  const groupBreakdown = summary && hasGroup ? breakdown(expectedRows, summary.foundHosts, 'group') : [];
  const groupOrder = new Map(groupBreakdown.map((entry, index) => [entry.group ?? '', index]));
  const missingNeedle = missingFilter.trim().toLowerCase();
  const matchingMissing = (summary?.missingHosts ?? []).filter((row) => {
    if (!missingNeedle) return true;
    return (
      row.host.toLowerCase().includes(missingNeedle) ||
      (row.group ?? '').toLowerCase().includes(missingNeedle) ||
      (row.category ?? '').toLowerCase().includes(missingNeedle)
    );
  });
  if (hasGroup) {
    matchingMissing.sort(
      (a, b) =>
        (groupOrder.get(a.group || '(blank)') ?? Number.MAX_SAFE_INTEGER) -
        (groupOrder.get(b.group || '(blank)') ?? Number.MAX_SAFE_INTEGER),
    );
  }
  const missingPageCount = Math.max(1, Math.ceil(matchingMissing.length / MISSING_PAGE_SIZE));
  const activeMissingPage = Math.min(missingPage, missingPageCount - 1);
  const pagedMissing = matchingMissing.slice(
    activeMissingPage * MISSING_PAGE_SIZE,
    (activeMissingPage + 1) * MISSING_PAGE_SIZE,
  );

  const selectedLeaderGroups = groups.filter((group) => settings.groups.includes(group.id));
  const leaderByKey = new Map(
    selectedLeaderGroups.map((group) => [
      group.id.toLowerCase(),
      {
        group,
        counts: runData?.groupCounts[group.id] ?? { deployed: 0, connected: 0, sending: 0 },
      },
    ]),
  );
  const groupSplitRows = (() => {
    if (!summary || activeSplit !== 'group') return [];
    const seen = new Set<string>();
    const rows = groupBreakdown.map((entry) => {
      const name = entry.group ?? '(blank)';
      const matched = leaderByKey.get(name.toLowerCase());
      if (matched) seen.add(matched.group.id.toLowerCase());
      return {
        key: 'csv:' + name,
        label: matched ? groupLabel(matched.group) : name,
        expected: entry.expected,
        found: entry.found,
        missing: entry.missing,
        leader: matched
          ? {
              ...matched.counts,
              notSending: Math.max(0, matched.counts.connected - matched.counts.sending),
            }
          : null,
      };
    });
    for (const [key, matched] of leaderByKey) {
      if (seen.has(key)) continue;
      const notSending = Math.max(0, matched.counts.connected - matched.counts.sending);
      rows.push({
        key: 'leader:' + matched.group.id,
        label: groupLabel(matched.group),
        expected: 0,
        found: 0,
        missing: 0,
        leader: { ...matched.counts, notSending },
      });
    }
    return rows
      .filter(
        (row) =>
          row.expected > 0 ||
          row.found > 0 ||
          row.missing > 0 ||
          (row.leader !== null &&
            (row.leader.deployed > 0 ||
              row.leader.connected > 0 ||
              row.leader.sending > 0 ||
              row.leader.notSending > 0)),
      )
      .sort((a, b) => {
        const aIsCsv = a.expected > 0 ? 0 : 1;
        const bIsCsv = b.expected > 0 ? 0 : 1;
        if (aIsCsv !== bIsCsv) return aIsCsv - bIsCsv;
        if (a.expected > 0) return b.missing - a.missing || a.label.localeCompare(b.label);
        return (b.leader?.notSending ?? 0) - (a.leader?.notSending ?? 0) || a.label.localeCompare(b.label);
      });
  })();
  const leaderOnlyRows = selectedLeaderGroups
    .map((group) => {
      const counts = runData?.groupCounts[group.id] ?? { deployed: 0, connected: 0, sending: 0 };
      const notSending = Math.max(0, counts.connected - counts.sending);
      return { group, label: groupLabel(group), counts, notSending };
    })
    .filter((row) => row.counts.deployed > 0 || row.counts.connected > 0 || row.counts.sending > 0 || row.notSending > 0)
    .sort((a, b) => b.notSending - a.notSending || a.label.localeCompare(b.label));
  const categoryBreakdownRows =
    summary && (activeSplit === 'category' || activeSplit === 'group_category')
      ? breakdown(expectedRows, summary.foundHosts, activeSplit)
      : [];
  const groupTotals = Object.values(runData?.groupCounts ?? {}).reduce(
    (total, value) => ({
      deployed: total.deployed + value.deployed,
      connected: total.connected + value.connected,
      sending: total.sending + value.sending,
    }),
    { deployed: 0, connected: 0, sending: 0 },
  );
  const canRun =
    (currentExpected ? currentExpected.rows.length > 0 : settings.chunkCount > 0) &&
    settings.groups.length > 0 &&
    (IS_DEMO || settings.validationQuery.trim().length > 0) &&
    !groupsLoading &&
    !busy;

  return (
    <>
      <Card title="Expected host list" note={fileName || 'CSV required'}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 18 }}>
          <label>
            <span className="control-label">CSV file</span>
            <input
              className="select"
              type="file"
              disabled={busy}
              accept=".csv,text/csv"
              onChange={(event) => void chooseFile(event.currentTarget.files?.[0])}
            />
          </label>
          <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
            <div>Required header: host. Optional headers: group, category. Header names ignore case.</div>
            <pre style={{ margin: '7px 0 0', whiteSpace: 'pre-wrap', fontFamily: 'var(--mono)' }}>
              {'host,group,category\nHOST0001,WS-FLEET-A,WEB\nHOST0002,WS-FLEET-A,API'}
            </pre>
          </div>
        </div>
        {expected ? (
          <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>
            {formatCount(expected.sourceRows)} parsed rows · {formatCount(expected.rows.length)} distinct expected hosts ·{' '}
            {formatCount(expected.duplicateRows)} duplicate rows · {formatCount(expected.emptyHostRows)} empty host rows.
            {' '}Running replaces the stored list for everyone.
          </div>
        ) : (
          <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>
            {settings.storedList
              ? `No file chosen. Run coverage uses the stored list: ${formatCount(settings.storedList.hosts)} hosts from ${settings.storedList.fileName}, uploaded ${new Date(settings.storedList.uploadedAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}${settings.storedList.uploadedBy ? ` by ${settings.storedList.uploadedBy}` : ''}.`
              : settings.chunkCount > 0
                ? `No file chosen. Run coverage uses the stored list (${formatCount(settings.chunkCount)} lookup chunks), uploaded before this version.${settings.lastRun ? ` Last run found ${formatCount(settings.lastRun.expected)} expected hosts.` : ''}`
                : 'No file chosen and no stored list. Choose a CSV to run coverage.'}
          </div>
        )}
        {fileError && <div className="error-banner" style={{ marginTop: 12 }}>{fileError}</div>}
        {expected && expected.duplicateKeyCount > 0 && (
          <div className="muted" style={{ marginTop: 10, fontSize: 12.5 }}>
            <strong>{formatCount(expected.duplicateKeyCount)} duplicate keys</strong>
            {expected.duplicateConflictCount > 0 && (
              <span> · {formatCount(expected.duplicateConflictCount)} keys disagree on group or category</span>
            )}
            <div className="mono" style={{ marginTop: 5, overflowWrap: 'anywhere' }}>
              {expected.duplicateKeys.join(', ')}
            </div>
            {expected.duplicateConflictCount > 0 && (
              <div style={{ marginTop: 5 }}>
                Conflicting keys: {expected.duplicateConflicts.join(', ')}
              </div>
            )}
          </div>
        )}
        {expected && expected.unknownGroupCount > 0 && (
          <div className="error-banner" style={{ marginTop: 10 }}>
            CSV group values not found in Leader groups: {expected.unknownGroups.join(', ')}
          </div>
        )}
      </Card>

      <Card title="Coverage settings">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18 }}>
          <label>
            <span className="control-label">Host field</span>
            <input
              className="select mono"
              value={settings.hostField}
              disabled={busy}
              placeholder="host"
              onChange={(event) => changeSettings({ hostField: event.target.value })}
            />
          </label>
        </div>
        <label style={{ display: 'block', marginTop: 16 }}>
          <span className="control-label">Validation query</span>
          <textarea
            className="select logic-query"
            value={settings.validationQuery}
            disabled={busy}
            rows={5}
            spellCheck={false}
            placeholder={'dataset="your_dataset" | where ...'}
            onChange={(event) => changeSettings({ validationQuery: event.target.value })}
            style={{ width: '100%', resize: 'vertical' }}
          />
        </label>
        <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
          The query should return events containing the selected host field. Use a dataset or search expression first.
        </div>
      </Card>

      <Card title="Groups and fleets" note={settings.groups.length + ' selected'}>
        <label style={{ maxWidth: 420 }}>
          <span className="control-label">Filter groups</span>
          <input
            className="select"
            value={groupFilter}
            disabled={busy}
            onChange={(event) => setGroupFilter(event.target.value)}
            placeholder="Filter by group name"
          />
        </label>
        <div style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
          <button
            className="btn btn-sm"
            disabled={busy || visibleGroups.length === 0}
            onClick={() =>
              changeSettings({
                groups: Array.from(new Set([...settings.groups, ...visibleGroups.map((group) => group.id)])),
              })
            }
          >
            Select all shown
          </button>
          <button className="btn btn-sm" disabled={busy} onClick={() => changeSettings({ groups: [] })}>
            Clear
          </button>
          {groupsLoading && <span className="muted">Loading groups…</span>}
        </div>
        {groupsError && <div className="error-banner">{groupsError}</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px 16px' }}>
          {visibleGroups.map((group) => (
            <label key={group.id} className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                disabled={busy}
                checked={settings.groups.includes(group.id)}
                onChange={(event) =>
                  changeSettings({
                    groups: event.target.checked
                      ? [...settings.groups, group.id]
                      : settings.groups.filter((id) => id !== group.id),
                  })
                }
              />
              <span>{groupLabel(group)}</span>
              <span className="mono" style={{ marginLeft: 'auto' }}>
                {group.workerCount?.toLocaleString() ?? '—'}
              </span>
            </label>
          ))}
          {!groupsLoading && visibleGroups.length === 0 && <div className="muted">No matching groups.</div>}
        </div>
        {groups.length === 0 && !groupsLoading && !groupsError && (
          <div className="center-state">No worker groups or fleets are available.</div>
        )}
      </Card>

      <Card title="Run coverage">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={!canRun} onClick={() => void performRun(currentExpected, settings, fileName)}>
            {busy ? 'Running…' : 'Run coverage'}
          </button>
          {busy && (
            <button className="btn" onClick={() => runAbort.current?.abort()}>
              Cancel
            </button>
          )}
          {expected && expected.rows.length === 0 && (
            <span className="muted">Choose a CSV with at least one non-empty host.</span>
          )}
          {settings.groups.length === 0 && <span className="muted">Select at least one group or fleet.</span>}
          {IS_DEMO && <span className="demo-badge">Generic demo data</span>}
        </div>
        {runError && <div className="error-banner" style={{ marginTop: 12 }}>{runError}</div>}
        {!runData && settings.lastRun && (
          <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>
            Last run {new Date(settings.lastRun.at).toLocaleString()} · Expected {formatCount(settings.lastRun.expected)} ·
            {' '}Found {formatCount(settings.lastRun.found)} · Deployed {formatCount(settings.lastRun.deployed)} ·
            {' '}Connected {formatCount(settings.lastRun.connected)} · Sending {formatCount(settings.lastRun.sending)}
          </div>
        )}
      </Card>

      {runData && summary && (
        <>
          <div className="grid grid-3">
            <StatTile label="Expected" value={formatCount(summary.expected)} accent="var(--accent)" />
            <StatTile label="Found" value={formatCount(summary.found)} accent="var(--good)" />
            <StatTile label="% found" value={percent(summary.found, summary.expected)} accent="var(--series-in)" />
            <StatTile label="Deployed" value={formatCount(groupTotals.deployed)} accent="var(--accent)" />
            <StatTile label="Connected" value={formatCount(groupTotals.connected)} accent="var(--good)" />
            <StatTile label="Sending" value={formatCount(groupTotals.sending)} accent="var(--series-in)" />
          </div>

          <Card title="Search results" note={formatCount(summary.searchRows) + ' rows → ' + formatCount(summary.distinctHosts) + ' distinct hosts'}>
            <div className="muted" style={{ fontSize: 12.5 }}>
              {summary.multiSpellingCount > 0 && (
                <div>
                  {formatCount(summary.multiSpellingCount)} hosts have multiple raw spellings
                  <div className="mono" style={{ marginTop: 5, overflowWrap: 'anywhere' }}>
                    {summary.multiSpellings.join(', ')}
                  </div>
                </div>
              )}
              {runData.search.total > runData.search.rows.length && (
                <div style={{ marginTop: summary.multiSpellingCount > 0 ? 6 : 0 }}>
                  Showing {formatCount(runData.search.rows.length)} of {formatCount(runData.search.total)} Search rows.
                </div>
              )}
              <div style={{ marginTop: summary.multiSpellingCount > 0 || runData.search.total > runData.search.rows.length ? 6 : 0 }}>
                Expected list stored in {formatCount(runData.chunkCount)} lookup chunk(s).
              </div>
            </div>
          </Card>

          <Card title="Breakdown">
            {splitOptions.length > 0 && (
              <div style={{ marginBottom: 14 }}>
                <span className="control-label">Split by</span>
                <div className="pill-tabs">
                  {splitOptions.map((option) => (
                    <button
                      key={option.id}
                      className={`pill-tab ${activeSplit === option.id ? 'active' : ''}`}
                      onClick={() => setSplitBy(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="table-wrap">
              {activeSplit === 'group' ? (
                <table className="data">
                  <thead>
                    <tr>
                      <th className="no-sort">Group</th>
                      <th className="no-sort num">Expected</th>
                      <th className="no-sort num">Found</th>
                      <th className="no-sort num">Missing</th>
                      <th className="no-sort num">% found</th>
                      <th className="no-sort num">Deployed</th>
                      <th className="no-sort num">Connected</th>
                      <th className="no-sort num">Sending</th>
                      <th className="no-sort num">Not sending</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupSplitRows.map((row) => (
                      <tr key={row.key}>
                        <td>{row.label}</td>
                        <td className="num">{formatCount(row.expected)}</td>
                        <td className="num">{formatCount(row.found)}</td>
                        <td className="num">{formatCount(row.missing)}</td>
                        <td className="num">{percent(row.found, row.expected)}</td>
                        <td className="num">{row.leader ? formatCount(row.leader.deployed) : '—'}</td>
                        <td className="num">{row.leader ? formatCount(row.leader.connected) : '—'}</td>
                        <td className="num">{row.leader ? formatCount(row.leader.sending) : '—'}</td>
                        <td className="num">{row.leader ? formatCount(row.leader.notSending) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : activeSplit === 'category' || activeSplit === 'group_category' ? (
                <table className="data">
                  <thead>
                    <tr>
                      {activeSplit === 'group_category' && <th className="no-sort">Group</th>}
                      <th className="no-sort">Category</th>
                      <th className="no-sort num">Expected</th>
                      <th className="no-sort num">Found</th>
                      <th className="no-sort num">Missing</th>
                      <th className="no-sort num">% found</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categoryBreakdownRows.map((row) => (
                      <tr key={(row.group ?? '') + '\0' + (row.category ?? '')}>
                        {activeSplit === 'group_category' && <td>{row.group}</td>}
                        <td>{row.category}</td>
                        <td className="num">{formatCount(row.expected)}</td>
                        <td className="num">{formatCount(row.found)}</td>
                        <td className="num">{formatCount(row.missing)}</td>
                        <td className="num">{percent(row.found, row.expected)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="data">
                  <thead>
                    <tr>
                      <th className="no-sort">Group</th>
                      <th className="no-sort num">Deployed</th>
                      <th className="no-sort num">Connected</th>
                      <th className="no-sort num">Sending</th>
                      <th className="no-sort num">Not sending</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderOnlyRows.map(({ group, label, counts, notSending }) => (
                      <tr key={group.id}>
                        <td>{label}</td>
                        <td className="num">{formatCount(counts.deployed)}</td>
                        <td className="num">{formatCount(counts.connected)}</td>
                        <td className="num">{formatCount(counts.sending)}</td>
                        <td className="num">{formatCount(notSending)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>

          <Card title="Missing hosts" note={formatCount(summary.missingHosts.length) + ' missing'}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ flex: '1 1 260px', maxWidth: 420 }}>
                <span className="control-label">Filter missing hosts</span>
                <input
                  className="select mono"
                  value={missingFilter}
                  onChange={(event) => {
                    setMissingFilter(event.target.value);
                    setMissingPage(0);
                  }}
                  placeholder={hasGroup || hasCategory ? 'Filter host, group, or category' : 'Filter host keys'}
                />
              </label>
              <button
                className="btn btn-sm"
                disabled={matchingMissing.length === 0}
                onClick={() => downloadMissingCsv(matchingMissing, currentExpected?.headers, currentExpected ? fileName : '')}
              >
                Download CSV
              </button>
            </div>
            {pagedMissing.length === 0 ? (
              <div className="muted" style={{ marginTop: 12 }}>No matching hosts.</div>
            ) : (
              <>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        <th className="no-sort">Host</th>
                        {hasGroup && <th className="no-sort">Group</th>}
                        {hasCategory && <th className="no-sort">Category</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedMissing.map((row) => (
                        <tr key={row.host}>
                          <td className="mono">{row.host}</td>
                          {hasGroup && <td>{row.group || '(blank)'}</td>}
                          {hasCategory && <td>{row.category || '(blank)'}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager
                  page={activeMissingPage}
                  pageSize={MISSING_PAGE_SIZE}
                  total={matchingMissing.length}
                  onPage={setMissingPage}
                />
              </>
            )}
          </Card>

          <Card title="Found but not expected" note={formatCount(summary.unexpectedCount) + ' hosts'}>
            <div className="mono" style={{ overflowWrap: 'anywhere' }}>
              {summary.unexpectedHosts.map((host) => host.host).join(', ') || 'No unexpected hosts.'}
            </div>
            {summary.unexpectedHosts.length < summary.unexpectedCount && (
              <div className="muted" style={{ marginTop: 7, fontSize: 12 }}>
                Showing the first {formatCount(summary.unexpectedHosts.length)} hosts.
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
