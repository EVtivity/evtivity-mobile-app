// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Compares what the app asks the phone for with the lists below, so no plugin
// takes a permission away (the QR scanner lost the camera that way) or adds one.
//
//   node scripts/check-permissions.mjs                 the native config the plugins produce
//   node scripts/check-permissions.mjs --apk <file>    a built Android app (needs ANDROID_HOME)
//   node scripts/check-permissions.mjs --plist <file>  the Info.plist of a built iOS app (macOS)
//
// A new permission goes on the list in the change that needs it.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** What the driver is asked for, or what a feature needs. Each one must be there. */
const ANDROID = [
  'android.permission.ACCESS_COARSE_LOCATION', // chargers nearby
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.CAMERA', // the QR scanner
  'android.permission.INTERNET',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.USE_BIOMETRIC', // the app lock
  'android.permission.USE_FINGERPRINT',
  'android.permission.VIBRATE',
];

/** Added by libraries in the build, granted without a question and harmless. */
const ANDROID_LIBRARIES = [
  /^android\.permission\.(ACCESS_NETWORK_STATE|RECEIVE_BOOT_COMPLETED|WAKE_LOCK)$/,
  /^android\.permission\.(DETECT_SCREEN_CAPTURE|HIDE_OVERLAY_WINDOWS)$/,
  /^com\.google\.android\.(c2dm\.permission\.RECEIVE|finsky\.permission\.\w+)$/,
  /\.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION$/,
  // The number on the app icon, one permission per phone maker.
  /^(com\.(sec|htc|sonyericsson|sonymobile|anddoes|majeur|huawei|oppo)|me\.everything)\./,
  /^android\.permission\.READ_APP_BADGE$/,
];

/** The texts iOS shows with its question. Without one, iOS ends the app. */
const IOS = [
  'NSCameraUsageDescription',
  'NSFaceIDUsageDescription',
  'NSLocationWhenInUseUsageDescription',
  'NSPhotoLibraryUsageDescription',
];

/** Never asked: the App Store wants the texts because a library could ask. */
const IOS_LIBRARIES = [
  'NSLocationAlwaysAndWhenInUseUsageDescription',
  'NSLocationAlwaysUsageDescription',
  'NSMotionUsageDescription',
];

const problems = [];

function compare(name, found, needed, allowed) {
  for (const p of needed) if (!found.includes(p)) problems.push(`${name}: ${p} is missing`);
  for (const p of found) {
    if (!needed.includes(p) && !allowed(p)) problems.push(`${name}: ${p} is not on the list`);
  }
}

function checkAndroid(name, found) {
  compare(name, found, ANDROID, (p) => ANDROID_LIBRARIES.some((re) => re.test(p)));
}

function checkIos(name, plist) {
  const texts = Object.keys(plist).filter((key) => key.endsWith('UsageDescription'));
  compare(name, texts, IOS, (key) => IOS_LIBRARIES.includes(key));
  for (const key of IOS) {
    // A text of a library ("Allow $(PRODUCT_NAME) to ...") does not say what for.
    if (typeof plist[key] === 'string' && !/ uses /.test(plist[key])) {
      problems.push(`${name}: ${key} does not say what the app uses it for: ${plist[key]}`);
    }
  }
}

function aapt() {
  const tools = path.join(process.env.ANDROID_HOME ?? '', 'build-tools');
  const versions = existsSync(tools) ? readdirSync(tools).sort().reverse() : [];
  const found = versions.map((v) => path.join(tools, v, 'aapt2')).find((file) => existsSync(file));
  if (found == null) throw new Error('No aapt2 in $ANDROID_HOME/build-tools');
  return found;
}

const [flag, file] = process.argv.slice(2);
if (flag === '--apk') {
  const out = execFileSync(aapt(), ['dump', 'permissions', file], { encoding: 'utf8' });
  const names = [...out.matchAll(/^uses-permission(?:-sdk-\d+)?: name='([^']+)'/gm)];
  checkAndroid(
    file,
    names.map((m) => m[1]),
  );
} else if (flag === '--plist') {
  const args = ['-convert', 'json', '-o', '-', file];
  checkIos(file, JSON.parse(execFileSync('plutil', args, { encoding: 'utf8' })));
} else {
  const args = ['expo', 'config', '--type', 'introspect', '--json'];
  const out = execFileSync('npx', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const { android, ios } = JSON.parse(out)._internal.modResults;
  const manifest = android.manifest.manifest['uses-permission'];
  checkAndroid(
    'Android config',
    manifest.filter((p) => p.$['tools:node'] !== 'remove').map((p) => p.$['android:name']),
  );
  checkIos('iOS config', ios.infoPlist);
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Permissions: as listed.');
