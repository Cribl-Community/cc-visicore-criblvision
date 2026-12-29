// Demo alerts, notification targets and saved searches, kept in localStorage.

import type { NotificationTarget, SavedSearch } from '../types';
import type { NotificationWithGroup } from '../client';

const DEMO_ALERTS_KEY = 'criblvision-demo-alerts';

export function loadDemoAlerts(): NotificationWithGroup[] {
  try {
    const raw = localStorage.getItem(DEMO_ALERTS_KEY);
    if (raw) return JSON.parse(raw) as NotificationWithGroup[];
  } catch {
    /* fall through to seed */
  }
  return [
    {
      id: 'criblvision-unhealthy-to-splunk',
      group: 'default',
      condition: 'unhealthy-dest',
      disabled: false,
      targets: ['system_email'],
      conf: { name: 'splunk-lb-firewall', timeWindow: '300s', notifyOnResolution: true },
      targetConfigs: [
        {
          id: 'system_email',
          conf: { subject: '[CriblVision] splunk-lb-firewall unhealthy', emailRecipient: { to: 'ops@example.com' } },
        },
      ],
    },
    {
      id: 'criblvision-nodata-win-events',
      group: 'Windows_Fleet',
      condition: 'no-data',
      disabled: true,
      targets: ['system_email'],
      conf: { name: 'in_windows_metrics', timeWindow: '15m', notifyOnResolution: true },
      targetConfigs: [
        {
          id: 'system_email',
          conf: { subject: '[CriblVision] in_windows_metrics silent', emailRecipient: { to: 'ops@example.com' } },
        },
      ],
    },
  ];
}

export function saveDemoAlerts(items: NotificationWithGroup[]): void {
  try {
    localStorage.setItem(DEMO_ALERTS_KEY, JSON.stringify(items));
  } catch {
    /* demo persistence is best-effort */
  }
}

export const DEMO_TARGETS_KEY = 'criblvision-demo-targets';

export function loadDemoTargets(): NotificationTarget[] {
  try {
    const raw = localStorage.getItem(DEMO_TARGETS_KEY);
    if (raw) return JSON.parse(raw) as NotificationTarget[];
  } catch {
    /* fall through */
  }
  return [];
}

const DEMO_SEARCH_ALERTS_KEY = 'criblvision-demo-search-alerts';

export function loadDemoSearchAlerts(): SavedSearch[] {
  try {
    const raw = localStorage.getItem(DEMO_SEARCH_ALERTS_KEY);
    if (raw) return JSON.parse(raw) as SavedSearch[];
  } catch {
    /* fall through to seed */
  }
  return [
    {
      id: 'worker_cpu_high',
      name: 'P2 - Worker CPU load high',
      description: 'Load average above 4 on any worker node',
      query: 'dataset="cribl_metrics" | where metric == "system.load_avg" and value > 4.0',
      earliest: '-1h',
      latest: 'now',
      schedule: {
        enabled: true,
        cronSchedule: '*/15 * * * *',
        tz: 'UTC',
        notifications: {
          disabled: false,
          items: [
            {
              id: 'worker_cpu_high_notification_1',
              condition: 'search',
              targets: ['system_email'],
              conf: { triggerType: 'resultsCount', triggerComparator: '>', triggerCount: 0 },
              targetConfigs: [
                {
                  id: 'system_email',
                  conf: { subject: '[P2] Worker CPU load high', emailRecipient: { to: 'ops@example.com' } },
                },
              ],
            },
          ],
        },
      },
    },
  ];
}

export function saveDemoSearchAlerts(items: SavedSearch[]): void {
  try {
    localStorage.setItem(DEMO_SEARCH_ALERTS_KEY, JSON.stringify(items));
  } catch {
    /* demo persistence is best-effort */
  }
}

export function demoNotificationTargets(): NotificationTarget[] {
  return [
    { id: 'system_email', type: 'smtp', status: { health: 'Green', metrics: { totalSent: 7, errorCnt: 0 } } },
    { id: 'system_notifications', type: 'bulletin_message', status: { health: 'Green' } },
    ...loadDemoTargets(),
  ];
}
