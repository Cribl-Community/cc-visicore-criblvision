// Demo log lines for the log pages and Source/Destination rows.

import type { IOLogs, LogEntry } from '../client';

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug', 'silly'] as const;

export const DEMO_LOG_MESSAGES: Record<string, { level: string; channel: string; message: string; reason?: string; weight: number }[]> = {
  error: [
    { level: 'error', channel: 'outputs', message: 'Failed to send to destination', reason: 'connect ECONNREFUSED 10.0.4.21:9997', weight: 6 },
    { level: 'error', channel: 'inputs', message: 'TLS handshake failed', reason: 'unable to verify the first certificate', weight: 2 },
  ],
  warn: [
    { level: 'warn', channel: 'pipelines', message: 'Dropping event, exceeded max size', weight: 14 },
    { level: 'warn', channel: 'outputs', message: 'Persistent queue backing up', reason: 'downstream unhealthy', weight: 5 },
    { level: 'warn', channel: 'license', message: 'Approaching daily ingest quota', weight: 3 },
  ],
  info: [
    { level: 'info', channel: 'server', message: '_raw stats', weight: 40 },
    { level: 'info', channel: 'cfg', message: 'Config committed', weight: 6 },
    { level: 'info', channel: 'inputs', message: 'Source started', weight: 8 },
  ],
  debug: [{ level: 'debug', channel: 'pipelines', message: 'Function eval', weight: 20 }],
  silly: [{ level: 'silly', channel: 'server', message: 'heartbeat', weight: 30 }],
};

export function demoLogEntries(rangeSeconds: number): LogEntry[] {
  const nowMs = Date.now();
  const entries: LogEntry[] = [];
  for (const level of LOG_LEVELS) {
    for (const tmpl of DEMO_LOG_MESSAGES[level]) {
      const count = Math.max(1, Math.round((tmpl.weight * rangeSeconds) / 900));
      for (let i = 0; i < count; i++) {
        const time = nowMs - Math.floor(Math.random() * rangeSeconds * 1000);
        entries.push({
          time,
          level: tmpl.level,
          channel: tmpl.channel,
          message: tmpl.message,
          reason: tmpl.reason,
          raw: {
            time: new Date(time).toISOString(),
            level: tmpl.level,
            channel: tmpl.channel,
            message: tmpl.message,
            ...(tmpl.reason ? { reason: tmpl.reason } : {}),
          },
        });
      }
    }
  }
  return entries.sort((a, b) => b.time - a.time);
}

export function demoIOLogs(kind: 'input' | 'output'): IOLogs {
  return {
    nodes: 1,
    groups: [
      {
        level: 'error',
        message: kind === 'input' ? 'Kafka client experienced an error' : 'connection error',
        reason: 'Connection error: getaddrinfo ENOTFOUND broker.example.internal',
        count: 42,
        last: Date.now() - 60_000,
        hosts: ['demo-worker-1'],
      },
    ],
  };
}
