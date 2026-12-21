import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Group } from '../api/types';
import { getCoverageGroups, runCoverage, type CoverageRun } from '../api/coverage';
import { IS_DEMO } from '../api/client';
import { demoCoverageCsvText } from '../api/demo/coverage';
import { Card, StatTile } from '../components/ui';
import {
  normalizeExpected,
  parseCsv,
  type NormalizedExpected,
  type ParsedCoverageCsv,
} from '../lib/coverage';
import { loadPrefs, savePrefs, type CoveragePrefs } from '../lib/prefs';

const DEFAULT_SETTINGS: CoveragePrefs = {
  groups: [],
  validationQuery: IS_DEMO ? 'dataset="demo_events"' : 'dataset="default_logs" | summarize by host',
  earliest: '-24h',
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

export function Coverage() {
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
      earliest: settings.earliest || '-24h',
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

  const performRun = useCallback(async (data: NormalizedExpected | null, options: CoveragePrefs) => {
    const controller = new AbortController();
    runAbort.current = controller;
    setBusy(true);
    setRunError(null);
    setRunData(null);
    try {
      const { groups, validationQuery, earliest, hostField, chunkCount } = options;
      const result = await runCoverage(
        data,
        groups,
        validationQuery,
        earliest,
        hostField,
        chunkCount,
        (uploadedChunkCount) => {
          const next = { ...options, chunkCount: uploadedChunkCount };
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
      const next = { ...options, chunkCount: result.chunkCount, lastRun };
      setSettings(next);
      savePrefs({ coverage: next });
    } catch (error) {
      setRunError(error instanceof Error ? error.message : String(error));
    } finally {
      if (runAbort.current === controller) runAbort.current = null;
      setBusy(false);
    }
  }, []);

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
    void performRun(expected, settings);
  }, [expected, groupsLoading, performRun, prefsLoaded, settings]);

  const visibleGroups = groups.filter((group) =>
    group.id.toLowerCase().includes(groupFilter.trim().toLowerCase()),
  );
  const summary = runData?.summary;
  const currentExpected = expected;
  const expectedRows = summary?.expectedRows ?? currentExpected?.rows ?? [];
  const hasGroup = summary?.hasGroup ?? currentExpected?.hasGroup ?? false;
  const hasCategory = summary?.hasCategory ?? currentExpected?.hasCategory ?? false;
  const sourceText = currentExpected
    ? 'Using the uploaded file ' + fileName
    : settings.chunkCount > 0
      ? 'Using the stored list (' + formatCount(settings.chunkCount) + ' lookup chunks)'
      : '';
  const groupOrder = new Map(summary?.byGroup.map((entry, index) => [entry.group, index]));
  const matchingMissing = (summary?.missingHosts ?? []).filter((host) =>
    host.host.toLowerCase().includes(missingFilter.trim().toLowerCase()),
  );
  if (hasGroup) {
    matchingMissing.sort(
      (a, b) =>
        (groupOrder.get(a.group || '(blank)') ?? Number.MAX_SAFE_INTEGER) -
        (groupOrder.get(b.group || '(blank)') ?? Number.MAX_SAFE_INTEGER),
    );
  }
  const filteredMissing = matchingMissing.slice(0, 500);
  const groupExpected = (groupId: string) =>
    expectedRows.filter((row) => row.group?.toLowerCase() === groupId.toLowerCase()).length;
  const groupMissing = (groupId: string) =>
    summary?.byGroup.find((entry) => entry.group.toLowerCase() === groupId.toLowerCase())?.missing ?? 0;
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
        {expected && (
          <div className="muted" style={{ marginTop: 12, fontSize: 12.5 }}>
            {formatCount(expected.sourceRows)} parsed rows · {formatCount(expected.rows.length)} distinct expected hosts ·{' '}
            {formatCount(expected.duplicateRows)} duplicate rows · {formatCount(expected.emptyHostRows)} empty host rows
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
            <span className="control-label">Time range</span>
            <input
              className="select mono"
              value={settings.earliest}
              disabled={busy}
              placeholder="-24h"
              onChange={(event) => changeSettings({ earliest: event.target.value })}
            />
          </label>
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
          <button className="btn btn-primary" disabled={!canRun} onClick={() => void performRun(currentExpected, settings)}>
            {busy ? 'Running…' : 'Run coverage'}
          </button>
          {busy && (
            <button className="btn" onClick={() => runAbort.current?.abort()}>
              Cancel
            </button>
          )}
          {sourceText && <span className="muted">{sourceText}</span>}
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
              {formatCount(summary.multiSpellingCount)} hosts have multiple raw spellings
              {summary.multiSpellingCount > 0 && (
                <div className="mono" style={{ marginTop: 5, overflowWrap: 'anywhere' }}>
                  {summary.multiSpellings.join(', ')}
                </div>
              )}
              {runData.search.total > runData.search.rows.length && (
                <div style={{ marginTop: 6 }}>
                  Showing {formatCount(runData.search.rows.length)} of {formatCount(runData.search.total)} Search rows.
                </div>
              )}
              <div style={{ marginTop: 6 }}>Expected list stored in {formatCount(runData.chunkCount)} lookup chunk(s).</div>
            </div>
          </Card>

          <Card title="By group">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Group</th>
                    {hasGroup && <th>Expected</th>}
                    {hasGroup && <th>Missing</th>}
                    <th>Deployed</th>
                    <th>Connected</th>
                    <th>Sending</th>
                    <th>Not sending</th>
                    <th>% of expected</th>
                  </tr>
                </thead>
                <tbody>
                  {groups
                    .filter((group) => settings.groups.includes(group.id))
                    .map((group) => {
                      const counts = runData.groupCounts[group.id] ?? { deployed: 0, connected: 0, sending: 0 };
                      const notSending = Math.max(0, counts.connected - counts.sending);
                      return {
                        group,
                        counts,
                        notSending,
                        expectedCount: groupExpected(group.id),
                        missingCount: groupMissing(group.id),
                      };
                    })
                    .sort((a, b) =>
                      hasGroup
                        ? b.missingCount - a.missingCount || groupLabel(a.group).localeCompare(groupLabel(b.group))
                        : b.notSending - a.notSending || groupLabel(a.group).localeCompare(groupLabel(b.group)),
                    )
                    .map(({ group, counts, notSending, expectedCount, missingCount }) => (
                      <tr key={group.id}>
                        <td>{groupLabel(group)}</td>
                        {hasGroup && <td>{formatCount(expectedCount)}</td>}
                        {hasGroup && <td>{formatCount(missingCount)}</td>}
                        <td>{formatCount(counts.deployed)}</td>
                        <td>{formatCount(counts.connected)}</td>
                        <td>{formatCount(counts.sending)}</td>
                        <td>{formatCount(notSending)}</td>
                        <td>{hasGroup ? percent(counts.sending, expectedCount) : '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>

          {hasCategory && (
            <Card title="By category">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Category</th><th>Expected</th><th>Found</th><th>% found</th></tr>
                  </thead>
                  <tbody>
                    {summary.byCategory.map((category) => (
                      <tr key={category.category}>
                        <td>{category.category}</td>
                        <td>{formatCount(category.expected)}</td>
                        <td>{formatCount(category.found)}</td>
                        <td>{percent(category.found, category.expected)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card title="Missing hosts" note={formatCount(summary.missingHosts.length) + ' missing'}>
            <label style={{ maxWidth: 420 }}>
              <span className="control-label">Filter missing hosts</span>
              <input
                className="select mono"
                value={missingFilter}
                onChange={(event) => setMissingFilter(event.target.value)}
                placeholder="Filter host keys"
              />
            </label>
            {hasGroup ? (
              filteredMissing.length === 0 ? (
                <div className="mono" style={{ marginTop: 10 }}>No matching hosts.</div>
              ) : (
                <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
                  {summary.byGroup.map((entry) => {
                    const hosts = filteredMissing
                      .filter((host) => (host.group || '(blank)') === entry.group)
                      .map((host) => host.host);
                    if (hosts.length === 0) return null;
                    return (
                      <div key={entry.group}>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                          {entry.group} ({formatCount(entry.missing)})
                        </div>
                        <div className="mono" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
                          {hosts.join(', ')}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <div className="mono" style={{ marginTop: 10, overflowWrap: 'anywhere' }}>
                {filteredMissing.map((host) => host.host).join(', ') || 'No matching hosts.'}
              </div>
            )}
            {filteredMissing.length < summary.missingHosts.length && (
              <div className="muted" style={{ marginTop: 7, fontSize: 12 }}>
                Showing {formatCount(filteredMissing.length)} matching hosts, up to the first 500.
              </div>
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
