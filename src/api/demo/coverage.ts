import type { Group } from '../types';

export const demoCoverageCsvText =
  'host,group,category\n' +
  'HOST0001,WS-FLEET-A,WEB\n' +
  'HOST0002,WS-FLEET-A,API\n' +
  'HOST0003,WS-FLEET-B,WEB\n' +
  '10.1.2.3,WS-FLEET-B,NETWORK\n' +
  'host0001.ws-fleet-a.example,WS-FLEET-A,API\n';

export const demoCoverageGroups: Group[] = [
  { id: 'WS-FLEET-A', type: 'stream', isFleet: true, workerCount: 20 },
  { id: 'WS-FLEET-B', type: 'edge', isFleet: true, workerCount: 16 },
];

export const demoCoverageCounts: Record<string, { deployed: number; connected: number; active: number; online: number }> = {
  'WS-FLEET-A': { deployed: 20, connected: 18, active: 15, online: 19 },
  'WS-FLEET-B': { deployed: 16, connected: 14, active: 11, online: 15 },
};

export const demoCoverageRows: Record<string, unknown>[] = [
  { host: 'HOST0001', f: 1, e: 1, rows: 42, spellings: 2, group: 'WS-FLEET-A', category: 'WEB' },
  { host: 'HOST0002', f: 0, e: 1, rows: 0, spellings: 0, group: 'WS-FLEET-A', category: 'API' },
  { host: 'HOST0003', f: 1, e: 1, rows: 24, spellings: 1, group: 'WS-FLEET-B', category: 'WEB' },
  { host: '10.1.2.3', f: 1, e: 1, rows: 18, spellings: 1, group: 'WS-FLEET-B', category: 'NETWORK' },
  { host: 'HOST0009', f: 1, e: 0, rows: 7, spellings: 1, group: '', category: '' },
];
