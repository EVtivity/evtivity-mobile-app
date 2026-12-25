// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Only the QR link logic and its entry points read the pending link store or
// call the CSMS code check, so every charger link goes through one decision
// (qrLinkStep) and no screen can start from a link on its own.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '../../..');
const ALLOWED = new Set([
  'src/lib/qr-link.ts',
  'src/lib/qr-link-store.ts',
  'src/features/qr-link.ts',
  'app/qr-link.tsx',
  'app/+native-intent.tsx',
  'src/features/entry-route.ts',
  'app/(tabs)/charge/scan.tsx',
  // Names every driver route of the API, calls none.
  'src/test-utils/api-error-codes.generated.ts',
]);

function sources(dir: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(rel);
    return /\.tsx?$/.test(entry.name) ? [rel] : [];
  });
}

describe('QR link source guard', () => {
  it('lets only the QR link files read the pending link store or call the code check', () => {
    const offenders = [...sources('app'), ...sources('src')].filter((rel) => {
      if (ALLOWED.has(rel)) return false;
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      return text.includes('qr/validate') || text.includes('useQrLinkStore');
    });
    expect(offenders).toEqual([]);
  });

  it('finds the files it guards', () => {
    const all = [...sources('app'), ...sources('src')];
    for (const rel of ALLOWED) expect(all).toContain(rel);
  });
});
