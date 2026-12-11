// Demo config commit history.

import type { CommitDetail, CommitInfo } from '../client';

export const DEMO_COMMITS: { author: string; email: string; message: string; hoursAgo: number }[] = [
  { author: 'j.woger', email: 'j.woger@example.com', message: 'Update pipeline: syslog-clean — drop debug fields', hoursAgo: 2 },
  { author: 'a.chen', email: 'a.chen@example.com', message: 'Add destination: splunk-hec-dr', hoursAgo: 9 },
  { author: 'j.woger', email: 'j.woger@example.com', message: 'Increase persistent queue size on AIO_Splunk', hoursAgo: 26 },
  { author: 'svc-cribl-ci', email: 'ci@example.com', message: 'Sync routes from staging branch', hoursAgo: 30 },
  { author: 'a.chen', email: 'a.chen@example.com', message: 'Fix regex in firewall-filter pipeline', hoursAgo: 55 },
  { author: 'j.woger', email: 'j.woger@example.com', message: 'Rotate TLS cert for in_syslog_tls', hoursAgo: 80 },
  { author: 'svc-cribl-ci', email: 'ci@example.com', message: 'Sync routes from staging branch', hoursAgo: 100 },
  { author: 'a.chen', email: 'a.chen@example.com', message: 'Remove unused lookup: legacy_hostmap', hoursAgo: 148 },
];

export const DEMO_HASHES = ['a3f9c21', 'e71b04d', '9c2a8f1', '4d6e0b7', 'f0a3c88', '2b7d1e4', '8c5f0a2', '1e9b3d6'];

export function demoCommitHistory(): CommitInfo[] {
  const nowMs = Date.now();
  return DEMO_COMMITS.map((c, i) => ({
    hash: DEMO_HASHES[i % DEMO_HASHES.length],
    authorName: c.author,
    authorEmail: c.email,
    date: nowMs - c.hoursAgo * 3600_000,
    message: c.message,
  }));
}

export function demoCommitDetail(): CommitDetail {
  return {
    message: 'demo commit',
    files: [
      {
        oldName: 'groups/default/pipelines/syslog-clean.json',
        newName: 'groups/default/pipelines/syslog-clean.json',
        isNew: false,
        isDeleted: false,
        isRename: false,
        isBinary: false,
        addedLines: 2,
        deletedLines: 1,
        blocks: [
          {
            header: '@@ -12,6 +12,7 @@ functions',
            lines: [
              { type: 'context', oldNumber: 12, newNumber: 12, content: '  { "id": "eval", "filter": "true" }' },
              { type: 'delete', oldNumber: 13, content: '  { "id": "eval", "conf": { "keep": ["host","level"] } }' },
              { type: 'insert', newNumber: 13, content: '  { "id": "eval", "conf": { "keep": ["host","level","source"] } }' },
              { type: 'insert', newNumber: 14, content: '  { "id": "drop", "filter": "level==\\"debug\\"" }' },
              { type: 'context', oldNumber: 14, newNumber: 15, content: '  { "id": "serialize" }' },
            ],
          },
        ],
      },
    ],
  };
}
