// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Runs check-permissions.mjs on made-up native configurations.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-permissions.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'check-permissions-'));

const NEEDED = [
  'ACCESS_COARSE_LOCATION',
  'ACCESS_FINE_LOCATION',
  'CAMERA',
  'INTERNET',
  'POST_NOTIFICATIONS',
  'USE_BIOMETRIC',
  'USE_FINGERPRINT',
  'VIBRATE',
];
const USE = 'EVtivity uses it.';
const PLIST = {
  NSCameraUsageDescription: USE,
  NSFaceIDUsageDescription: USE,
  NSLocationWhenInUseUsageDescription: USE,
  NSPhotoLibraryUsageDescription: USE,
};
const add = (name) => ({ $: { 'android:name': `android.permission.${name}` } });
const remove = (name) => ({ $: { ...add(name).$, 'tools:node': 'remove' } });

function check(permissions, infoPlist) {
  const file = path.join(dir, 'config.json');
  const manifest = { manifest: { 'uses-permission': permissions } };
  const modResults = { android: { manifest }, ios: { infoPlist } };
  writeFileSync(file, JSON.stringify({ _internal: { modResults } }));
  const run = spawnSync('node', [script, '--config', file], { encoding: 'utf8' });
  return run.status === 0 ? '' : run.stderr.trim();
}

const all = NEEDED.map(add);
const cases = [
  ['as listed', all, PLIST, ''],
  ['a removed permission is missing', [...all, remove('CAMERA')], PLIST, /CAMERA is missing/],
  ['a permission nobody listed', [...all, add('READ_SMS')], PLIST, /READ_SMS is not on the list/],
  ['a removed one nobody needs', [...all, remove('RECORD_AUDIO')], PLIST, ''],
  [
    'a text of a library',
    all,
    { ...PLIST, NSCameraUsageDescription: 'Allow $(PRODUCT_NAME) to access your camera' },
    /does not say what the app uses it for/,
  ],
  [
    'work in the background',
    all,
    { ...PLIST, UIBackgroundModes: ['location'] },
    /background mode: location is not on the list/,
  ],
];
try {
  for (const [name, permissions, plist, expected] of cases) {
    const said = check(permissions, plist);
    if (expected === '') assert.equal(said, '', name);
    else assert.match(said, expected, name);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`check-permissions: ${cases.length} passed`);
