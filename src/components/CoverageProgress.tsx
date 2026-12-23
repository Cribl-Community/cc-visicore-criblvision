import { useEffect, useState } from 'react';

import type { GroupCounts } from '../api/coverage';

export interface CoverageProgressState {
  /** Hosts in the list being uploaded; null when the run uses the stored list. */
  uploading: number | null;
  listSaved: boolean;
  groups: number;
  counted: GroupCounts[];
}

const focusDialog = (el: HTMLDivElement | null) => el?.focus();

function Step({ label, detail, state }: { label: string; detail: string; state: 'waiting' | 'running' | 'done' }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <span style={{ width: 18, textAlign: 'center' }}>
        {state === 'running' ? <span className="spinner" style={{ display: 'block' }} /> : state === 'done' ? '✓' : '·'}
      </span>
      <div>
        <div className={state === 'waiting' ? 'muted' : undefined}>{label}</div>
        <div className="muted" style={{ fontSize: 12 }}>{state === 'waiting' ? 'Waiting' : detail}</div>
      </div>
    </div>
  );
}

/** Covers the page while Coverage runs, because its settings can't change during a run. */
export function CoverageProgress({ progress, onCancel }: { progress: CoverageProgressState; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  const { uploading, listSaved, groups, counted } = progress;
  const sum = (key: keyof GroupCounts) => counted.reduce((total, c) => total + c[key], 0).toLocaleString();
  const groupsDone = counted.length === groups;
  const searching = groupsDone && (uploading === null || listSaved);

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Running coverage" tabIndex={-1} ref={focusDialog}>
        <div>
          <div className="card-title">Running coverage</div>
          <div className="muted" style={{ fontSize: 12, paddingTop: 6 }}>
            The page is locked until this finishes. Elapsed: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </div>
        </div>
        {uploading !== null && (
          <Step
            label="Save the host list"
            detail={uploading.toLocaleString() + ' hosts'}
            state={listSaved ? 'done' : 'running'}
          />
        )}
        <Step
          label="Count nodes in Leader groups"
          detail={`${counted.length} of ${groups} groups · ${sum('deployed')} deployed · ${sum('online')} online in the time range`}
          state={groupsDone ? 'done' : 'running'}
        />
        <Step
          label="Search for expected hosts"
          detail="Hosts that sent data, and missing hosts, appear when the search finishes."
          state={searching ? 'running' : 'waiting'}
        />
        <div>
          <button
            className="btn"
            disabled={cancelling}
            onClick={() => {
              setCancelling(true);
              onCancel();
            }}
          >
            {cancelling ? 'Cancelling…' : 'Cancel'}
          </button>
          {cancelling && uploading !== null && !listSaved && (
            <div className="muted" style={{ fontSize: 12, paddingTop: 6 }}>Finishing the list save first, so the stored list stays complete.</div>
          )}
        </div>
      </div>
    </div>
  );
}
