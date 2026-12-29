// Demo collection jobs and job errors.

import type { JobError } from '../types';
import type { JobWithGroup } from '../client';

export function demoJobs(): JobWithGroup[] {
  const nowMs = Date.now();
  const mk = (
    n: number,
    collector: string,
    group: string,
    state: string,
    failed: number,
    finished: number,
    opts: { cron?: string; events?: number; bytes?: number } = {},
  ): JobWithGroup => ({
    id: `${Math.floor(nowMs / 1000) - n * 300}.${1000 + n}.${opts.cron ? 'scheduled' : 'adhoc'}.${collector}`,
    group,
    args: {
      id: collector,
      type: 'collection',
      collector: { type: 'rest' },
      ...(opts.cron ? { schedule: { cronSchedule: opts.cron, enabled: true } } : {}),
    },
    status: { state },
    stats: {
      tasks: { finished, failed, cancelled: 0, inFlight: state === 'running' ? 1 : 0, count: finished + failed },
      state: { initializing: nowMs - n * 300_000, finished: state === 'finished' ? nowMs - n * 300_000 + 45_000 : 0 },
      collectedEvents: opts.events ?? 0,
      collectedBytes: opts.bytes ?? 0,
    },
  });
  return [
    mk(1, 'sailpoint-identity-sync', 'default', 'finished', 0, 4, { cron: '*/5 * * * *', events: 1840, bytes: 2.1e6 }),
    mk(2, 'webex-audit-pull', 'default', 'finished', 1, 1, { cron: '*/5 * * * *', events: 220, bytes: 4.4e5 }),
    mk(3, 's3-replay-window', 'default', 'running', 0, 2, { events: 51000, bytes: 8.2e7 }),
    mk(4, 'sailpoint-identity-sync', 'default', 'finished', 0, 4, { cron: '*/5 * * * *', events: 1795, bytes: 2.0e6 }),
    mk(5, 'tenable-scan-results', 'security-tools', 'failed', 2, 0, { cron: '0 * * * *' }),
    mk(6, 'webex-audit-pull', 'default', 'finished', 0, 2, { cron: '*/5 * * * *', events: 305, bytes: 6.1e5 }),
  ];
}

export function demoJobErrors(jobId: string): JobError[] {
  if (!jobId.includes('tenable-scan-results')) return [];
  return [
    {
      timestamp: Date.now() - 12 * 60_000,
      taskId: 'discover',
      error: {
        name: 'FatalTaskError',
        message: 'encountered fatal task error',
        reason: {
          message:
            'Discover failed: request to https://cloud.tenable.com/scans returned 401 Unauthorized — check the collector credentials.',
        },
      },
    },
  ];
}
