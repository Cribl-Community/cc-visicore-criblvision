import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Group } from '../api/types';
import { getCheckIns, getCoverageGroups, runCoverage, untilCancelled, type CoverageRun } from '../api/coverage';
import { getCurrentUser, IS_DEMO } from '../api/client';
import { demoCoverageCsvText } from '../api/demo/coverage';
import { CoverageProgress, type CoverageProgressState } from '../components/CoverageProgress';
import { Card, Pager, StatTile } from '../components/ui';
import { useAsync } from '../hooks/useAsync';
import {
  breakdown,
  normalizeExpected,
  notSeenSince,
  parseCsv,
  toMissingCsv,
  type BreakdownSplit,
  type ExpectedHost,
  type ExtraColumns,
  type NormalizedExpected,
  type ParsedCoverageCsv,
} from '../lib/coverage';
import { refreshPrefs, savePrefs, type CoveragePrefs, type CoverageStoredList } from '../lib/prefs';
import { TIME_RANGES, useApp } from '../state/AppContext';

const MISSING_PAGE_SIZE = 25;

const DEFAULT_SETTINGS: CoveragePrefs = {
  groups: [],
  validationQuery: IS_DEMO ? 'dataset="demo_events"' : 'dataset="default_logs" | summarize by host',
  hostField: 'host',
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

function rangeText(rangeId: string): string {
  return (TIME_RANGES.find((r) => r.id === rangeId)?.label ?? rangeId).toLowerCase();
}

function checkInText(time: number | undefined): string {
  return time ? new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'No record';
}

function downloadMissingCsv(rows: ExpectedHost[], headers?: string[], fileName = '', extra?: ExtraColumns) {
  const blob = new Blob([toMissingCsv(rows, headers, extra)], { type: 'text/csv;charset=utf-8' });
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
  const [storedList, setStoredList] = useState<CoverageStoredList | undefined>(undefined);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [hasSavedCoveragePrefs, setHasSavedCoveragePrefs] = useState(false);
  const [parsed, setParsed] = useState<ParsedCoverageCsv | null>(() =>
    IS_DEMO ? parseCsv(demoCoverageCsvText) : null,
  );
  const [fileName, setFileName] = useState(IS_DEMO ? 'demo-hosts.csv' : '');
  const [fileError, setFileError] = useState<string | null>(null);
  const [runData, setRunData] = useState<CoverageRun | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [progress, setProgress] = useState<CoverageProgressState | null>(null);
  const busy = progress !== null;
  const [groupFilter, setGroupFilter] = useState('');
  const [missingFilter, setMissingFilter] = useState('');
  const [missingPage, setMissingPage] = useState(0);
  const [notSeen, setNotSeen] = useState(false);
  const [notSeenDays, setNotSeenDays] = useState('7');
  const [splitBy, setSplitBy] = useState<BreakdownSplit | null>(null);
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
    void refreshPrefs().then((prefs) => {
      if (!alive) return;
      if (prefs.coverage) {
        setSettings({ ...DEFAULT_SETTINGS, ...prefs.coverage });
        setHasSavedCoveragePrefs(true);
      }
      if (prefs.coverageList) setStoredList(prefs.coverageList);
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
      validationQuery: settings.validationQuery || DEFAULT_SETTINGS.validationQuery,
      hostField: settings.hostField || DEFAULT_SETTINGS.hostField,
    };
    setSettings(next);
  }, [groups, groupsError, groupsLoading, hasSavedCoveragePrefs, prefsLoaded, settings]);

  const expected = useMemo<NormalizedExpected | null>(() => {
    if (!parsed) return null;
    return normalizeExpected(parsed, groups.map((group) => group.id));
  }, [groups, parsed]);

  // An edit saves all the settings together, so it has to wait for the saved ones and the groups.
  const settingsLocked = busy || !prefsLoaded || groupsLoading;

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
    setProgress({ uploading: data?.rows.length ?? null, listSaved: false, groups: options.groups.length, counted: [] });
    setRunError(null);
    setRunData(null);
    setMissingPage(0);
    let listStored = false;
    try {
      const user = data ? await untilCancelled(getCurrentUser(), controller.signal) : null;
      const uploadedBy = user?.email ?? user?.username;
      const result = await runCoverage(
        data,
        options.groups,
        options.validationQuery,
        '-' + range.id,
        Date.now() - range.rangeSeconds * 1000,
        options.hostField,
        () => {
          listStored = true;
          setProgress((p) => p && { ...p, listSaved: true });
          const list: CoverageStoredList = {
            fileName: uploadFileName,
            hosts: data?.rows.length ?? 0,
            uploadedAt: Date.now(),
            ...(uploadedBy ? { uploadedBy } : {}),
          };
          setStoredList(list);
          savePrefs({ coverageList: list });
        },
        controller.signal,
        (counts) => {
          // Counts from a stopped run can arrive after the next one starts.
          if (runAbort.current === controller) setProgress((p) => p && { ...p, counted: [...p.counted, counts] });
        },
      );
      if (controller.signal.aborted) return;
      setRunData(result);
      const lastRun = {
        at: Date.now(),
        rangeId: range.id,
        expected: result.summary.expected,
        found: result.summary.found,
        ...result.totals,
        sent: result.summary.distinctHosts,
      };
      const next = { ...options, lastRun };
      setSettings(next);
      savePrefs({ coverage: next });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRunError(controller.signal.aborted && listStored ? message + ' The uploaded list is stored.' : message);
    } finally {
      if (runAbort.current === controller) runAbort.current = null;
      setProgress(null);
    }
  }, [range.id, range.rangeSeconds]);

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
  const expectedRows = summary?.expectedRows ?? expected?.rows ?? [];
  const hasGroup = summary?.hasGroup ?? expected?.hasGroup ?? false;
  const hasCategory = summary?.hasCategory ?? expected?.hasCategory ?? false;
  const splitOptions: { id: BreakdownSplit; label: string }[] = [{ id: 'group', label: 'Group' }];
  if (hasCategory) splitOptions.push({ id: 'category', label: 'Category' });
  if (hasGroup && hasCategory) splitOptions.push({ id: 'group_category', label: 'Group + category' });
  const activeSplit = splitOptions.find((option) => option.id === splitBy)?.id ?? (hasCategory && !hasGroup ? 'category' : 'group');

  const groupBreakdown = summary && hasGroup ? breakdown(expectedRows, summary.foundHosts, 'group') : [];
  const groupOrder = new Map(groupBreakdown.map((entry, index) => [entry.group ?? '', index]));
  const missingNeedle = missingFilter.trim().toLowerCase();
  // Asked only while the filter is on: a long list takes many requests to the Leader.
  const checkInLoad = useAsync(
    () => (notSeen && summary ? getCheckIns(summary.missingHosts.map((row) => row.host)) : Promise.resolve(null)),
    [notSeen, summary ? settings.lastRun?.at : null],
  );
  const checkIns = notSeen && !checkInLoad.loading && !checkInLoad.error ? checkInLoad.data : null;
  const days = Number(notSeenDays);
  const missingHosts =
    checkIns && days > 0
      ? notSeenSince(summary?.missingHosts ?? [], checkIns.byHost, checkIns.at - days * 86_400_000)
      : (summary?.missingHosts ?? []);
  const matchingMissing = missingHosts.filter((row) => {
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

  const leaderCounts = runData?.groupCounts ?? {};
  const labels = new Map(groups.map((group) => [group.id, groupLabel(group)]));
  const listGroups = new Set(groupBreakdown.map((row) => row.group));
  // The list's groups, worst first, then the selected groups it doesn't name.
  const groupRows = [
    ...groupBreakdown.map((row) => ({ name: row.group ?? '', hosts: row })),
    ...settings.groups
      .filter((id) => !listGroups.has(id) && (leaderCounts[id]?.deployed ?? 0) > 0)
      .sort((a, b) => leaderCounts[b].deployed - leaderCounts[a].deployed)
      .map((id) => ({ name: id, hosts: null })),
  ];
  const categoryBreakdownRows =
    summary && (activeSplit === 'category' || activeSplit === 'group_category')
      ? breakdown(expectedRows, summary.foundHosts, activeSplit)
      : [];
  const groupTotals = runData?.totals ?? { deployed: 0, connected: 0, active: 0, online: 0 };
  const runRangeId = settings.lastRun?.rangeId ?? range.id;
  const lastData = `None in the ${rangeText(runRangeId)}`;
  const checkInColumns: ExtraColumns | undefined = checkIns
    ? {
        headers: ['last_check_in', 'last_data'],
        cells: (row) => {
          const time = checkIns.byHost.get(row.host);
          return [time ? new Date(time).toISOString() : 'No record', lastData];
        },
      }
    : undefined;
  const canRun =
    (expected ? expected.rows.length > 0 : Boolean(storedList)) &&
    settings.groups.length > 0 &&
    (IS_DEMO || settings.validationQuery.trim().length > 0) &&
    !groupsLoading &&
    !busy;

  return (
    <>
      {progress && <CoverageProgress progress={progress} onCancel={() => runAbort.current?.abort()} />}
      <Card title="Expected host list" note={fileName || (storedList ? 'Stored list' : 'CSV required')}>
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
            {storedList
              ? `No file chosen. Run coverage uses the stored list: ${formatCount(storedList.hosts)} hosts from ${storedList.fileName}, uploaded ${new Date(storedList.uploadedAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}${storedList.uploadedBy ? ` by ${storedList.uploadedBy}` : ''}.`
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
              disabled={settingsLocked}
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
            disabled={settingsLocked}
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
            disabled={settingsLocked || visibleGroups.length === 0}
            onClick={() =>
              changeSettings({
                groups: Array.from(new Set([...settings.groups, ...visibleGroups.map((group) => group.id)])),
              })
            }
          >
            Select all shown
          </button>
          <button className="btn btn-sm" disabled={settingsLocked} onClick={() => changeSettings({ groups: [] })}>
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
                disabled={settingsLocked}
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
          <button className="btn btn-primary" disabled={!canRun} onClick={() => void performRun(expected, settings, fileName)}>
            Run coverage
          </button>
          {expected && expected.rows.length === 0 && (
            <span className="muted">Choose a CSV with at least one non-empty host.</span>
          )}
          {settings.groups.length === 0 && <span className="muted">Select at least one group or fleet.</span>}
          {IS_DEMO && <span className="demo-badge">Generic demo data</span>}
        </div>
        {runError && <div className="error-banner" style={{ marginTop: 12 }}>{runError}</div>}
        {!runData && settings.lastRun && (
          <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>
            Last run {new Date(settings.lastRun.at).toLocaleString()} over the {rangeText(settings.lastRun.rangeId)} ·
            {' '}Expected {formatCount(settings.lastRun.expected)} · Deployed {formatCount(settings.lastRun.deployed)}
            {settings.lastRun.online !== undefined && settings.lastRun.sent !== undefined && (
              <>
                {' '}· Sent data {formatCount(settings.lastRun.sent)} ({percent(settings.lastRun.sent, settings.lastRun.online)} of online)
                {' '}· Online {formatCount(settings.lastRun.online)}
              </>
            )}
            {' '}· Missing {formatCount(settings.lastRun.expected - settings.lastRun.found)}
          </div>
        )}
      </Card>

      {runData && summary && (
        <>
          <div className="grid grid-6">
            <StatTile label="Expected" value={formatCount(summary.expected)} accent="var(--accent)" foot="Hosts in the expected list" />
            <StatTile
              label="Deployed"
              value={formatCount(groupTotals.deployed)}
              accent="var(--accent)"
              foot="Nodes in the selected groups, online or not"
            />
            <StatTile
              label={`Sent data in the ${rangeText(runRangeId)}`}
              value={formatCount(summary.distinctHosts)}
              accent="var(--chart-1)"
              foot={`Hosts the search returned. ${formatCount(summary.found)} are in the expected list.`}
            />
            <StatTile
              label="% of online sending data"
              value={percent(summary.distinctHosts, groupTotals.online)}
              accent="var(--chart-1)"
              foot="Sent data ÷ Online"
            />
            <StatTile
              label={`Online in the ${rangeText(runRangeId)}`}
              value={formatCount(groupTotals.online)}
              accent="var(--accent)"
              foot={`Nodes in the selected groups that checked in with the Leader. ${formatCount(groupTotals.connected)} are connected now.`}
            />
            <StatTile
              label="Missing"
              value={formatCount(summary.missingHosts.length)}
              accent="var(--chart-2)"
              foot="Expected hosts that sent no data. Many can be off."
            />
          </div>
          <div className="muted" style={{ fontSize: 12.5 }}>
            Online and Sent data are two totals, not matched host by host, so select the same groups that the search covers.
            {' '}A search that reads saved results covers only the time those results cover.
            {' '}Online is too low if a fleet removes disconnected nodes sooner than the time range.
            {range.id !== runRangeId && ' The time range changed. Run coverage again to update.'}
          </div>

          <Card title="Search results" note={formatCount(summary.searchRows) + ' rows → ' + formatCount(summary.distinctHosts) + ' distinct hosts'}>
            <div className="muted" style={{ fontSize: 12.5 }}>
              The search returned {formatCount(summary.distinctHosts)} hosts: {formatCount(summary.found)} are in the expected list and{' '}
              {formatCount(summary.unexpectedCount)} are not.
            </div>
            {summary.multiSpellingCount > 0 && (
              <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
                {formatCount(summary.multiSpellingCount)} hosts have multiple raw spellings
                <div className="mono" style={{ marginTop: 5, overflowWrap: 'anywhere' }}>
                  {summary.multiSpellings.join(', ')}
                </div>
              </div>
            )}
          </Card>

          <Card title="Breakdown">
            {splitOptions.length > 1 && (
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
                      <th className="no-sort num">Deployed</th>
                      <th className="no-sort num">Sent data</th>
                      <th className="no-sort num">% of expected</th>
                      <th className="no-sort num">Connected</th>
                      <th className="no-sort num">Missing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupRows.map(({ name, hosts }) => {
                      const leader = leaderCounts[name];
                      return (
                        <tr key={name}>
                          <td>{labels.get(name) ?? name}</td>
                          <td className="num">{hosts ? formatCount(hosts.expected) : '—'}</td>
                          <td className="num">{leader ? formatCount(leader.deployed) : '—'}</td>
                          <td className="num">{hosts ? formatCount(hosts.found) : '—'}</td>
                          <td className="num">{hosts ? percent(hosts.found, hosts.expected) : '—'}</td>
                          <td className="num">
                            {leader ? (
                              <>
                                {formatCount(leader.connected)}
                                <div className="muted" style={{ fontSize: 11.5 }}>{formatCount(leader.active)} active</div>
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="num">{hosts ? formatCount(hosts.missing) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <table className="data">
                  <thead>
                    <tr>
                      {activeSplit === 'group_category' && <th className="no-sort">Group</th>}
                      <th className="no-sort">Category</th>
                      <th className="no-sort num">Expected</th>
                      <th className="no-sort num">Sent data</th>
                      <th className="no-sort num">% of expected</th>
                      <th className="no-sort num">Missing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categoryBreakdownRows.map((row) => (
                      <tr key={(row.group ?? '') + '\0' + (row.category ?? '')}>
                        {activeSplit === 'group_category' && <td>{row.group}</td>}
                        <td>{row.category}</td>
                        <td className="num">{formatCount(row.expected)}</td>
                        <td className="num">{formatCount(row.found)}</td>
                        <td className="num">{percent(row.found, row.expected)}</td>
                        <td className="num">{formatCount(row.missing)}</td>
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
                  style={{ width: '100%' }}
                />
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={notSeen}
                    onChange={(event) => {
                      setNotSeen(event.target.checked);
                      setMissingPage(0);
                    }}
                  />
                  Not seen in
                </label>
                <input
                  className="select"
                  type="number"
                  min={1}
                  aria-label="Days not seen"
                  value={notSeenDays}
                  onChange={(event) => {
                    setNotSeenDays(event.target.value);
                    setMissingPage(0);
                  }}
                  style={{ width: 70, paddingRight: 8 }}
                />
                days
              </div>
              <button
                className="btn btn-sm"
                disabled={matchingMissing.length === 0 || (notSeen && checkInLoad.loading)}
                onClick={() =>
                  downloadMissingCsv(matchingMissing, expected?.headers, expected ? fileName : '', checkInColumns)
                }
              >
                Download CSV
              </button>
            </div>
            {notSeen && checkInLoad.loading && (
              <div className="muted" role="status" style={{ marginTop: 12 }}>Asking the Leader for last check-ins…</div>
            )}
            {notSeen && !checkInLoad.loading && checkInLoad.error && (
              <div className="error-banner" style={{ marginTop: 12 }}>
                Could not read last check-ins, so every missing host is shown.
                {/* Only the status: the full message holds the request, with up to 100 host names. */}
                {' '}{checkInLoad.error.split('→').pop()}
              </div>
            )}
            {checkIns && (
              <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>
                {formatCount(missingHosts.length)} of {formatCount(summary.missingHosts.length)} missing hosts.
                {' '}Last check-in comes from the Leader. No record means the Leader doesn't list the host.
              </div>
            )}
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
                        {checkIns && <th className="no-sort">Last check-in</th>}
                        {checkIns && <th className="no-sort">Last data</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {pagedMissing.map((row) => (
                        <tr key={row.host}>
                          <td className="mono">{row.host}</td>
                          {hasGroup && <td>{row.group || '(blank)'}</td>}
                          {hasCategory && <td>{row.category || '(blank)'}</td>}
                          {checkIns && <td>{checkInText(checkIns.byHost.get(row.host))}</td>}
                          {checkIns && <td>{lastData}</td>}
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

          <Card title="Sent data but not expected" note={formatCount(summary.unexpectedCount) + ' hosts'}>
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
