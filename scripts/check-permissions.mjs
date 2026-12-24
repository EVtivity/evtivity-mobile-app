// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// Compares what the app asks the phone for with the lists below, so no plugin
// takes a permission away (the QR scanner lost the camera that way) or adds one.
//
//   node scripts/check-permissions.mjs                 the native config the plugins produce
//   node scripts/check-permissions.mjs --apk <file>    a built Android app (needs ANDROID_HOME)
//   node scripts/check-permissions.mjs --aab <file>    an Android bundle for the store
//   node scripts/check-permissions.mjs --plist <file>  the Info.plist of a built iOS app (macOS)
//   node scripts/check-permissions.mjs --ipa <file>    an iOS app for the store (macOS)
//
// A new permission goes on the list in the change that needs it.

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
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

/** What the app may do in the background: nothing. */
const IOS_BACKGROUND_MODES = [];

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
  compare(
    `${name}, background mode`,
    plist.UIBackgroundModes ?? [],
    IOS_BACKGROUND_MODES,
    () => false,
  );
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

function checkBuilt(apk, name) {
  const out = execFileSync(aapt(), ['dump', 'permissions', apk], { encoding: 'utf8' });
  const names = [...out.matchAll(/^uses-permission(?:-sdk-\d+)?: name='([^']+)'/gm)];
  checkAndroid(
    name,
    names.map((m) => m[1]),
  );
}

function readPlist(plist) {
  const args = ['-convert', 'json', '-o', '-', plist];
  return JSON.parse(execFileSync('plutil', args, { encoding: 'utf8' }));
}

const [flag, file] = process.argv.slice(2);
if (flag === '--apk') {
  checkBuilt(file, file);
} else if (flag === '--aab') {
  // aapt2 reads apps only: the base module of a bundle is one, once its files lie as in an app.
  const dir = mkdtempSync(path.join(tmpdir(), 'permissions-'));
  try {
    const bundle = path.resolve(file);
    execFileSync('unzip', [
      '-qo',
      bundle,
      'base/manifest/AndroidManifest.xml',
      'base/resources.pb',
      // The resource table names them, and aapt2 looks for each.
      'base/res/*',
      '-d',
      dir,
    ]);
    const app = path.join(dir, 'app');
    mkdirSync(app);
    renameSync(
      path.join(dir, 'base/manifest/AndroidManifest.xml'),
      path.join(app, 'AndroidManifest.xml'),
    );
    renameSync(path.join(dir, 'base/res'), path.join(app, 'res'));
    renameSync(path.join(dir, 'base/resources.pb'), path.join(app, 'resources.pb'));
    execFileSync('zip', ['-qr', '../proto.apk', '.'], { cwd: app });
    const apk = path.join(dir, 'app.apk');
    execFileSync(aapt(), ['convert', '--output-format', 'binary', '-o', apk, `${dir}/proto.apk`]);
    checkBuilt(apk, file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else if (flag === '--ipa') {
  const dir = mkdtempSync(path.join(tmpdir(), 'permissions-'));
  try {
    execFileSync('unzip', ['-qo', path.resolve(file), 'Payload/*.app/Info.plist', '-d', dir]);
    const [app] = readdirSync(path.join(dir, 'Payload'));
    checkIos(file, readPlist(path.join(dir, 'Payload', app, 'Info.plist')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else if (flag === '--plist') {
  checkIos(file, readPlist(file));
} else {
  // --config <file> reads an introspected config from a file (the test of this script).
  const args = ['expo', 'config', '--type', 'introspect', '--json'];
  const out =
    flag === '--config'
      ? readFileSync(file, 'utf8')
      : execFileSync('npx', args, {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
  const { android, ios } = JSON.parse(out)._internal.modResults;
  const manifest = android.manifest.manifest['uses-permission'];
  // One plugin adds a permission, another removes it: the removal wins in the build.
  const names = (removed) =>
    manifest
      .filter((p) => (p.$['tools:node'] === 'remove') === removed)
      .map((p) => p.$['android:name']);
  const removed = names(true);
  checkAndroid(
    'Android config',
    names(false).filter((name) => !removed.includes(name)),
  );
  checkIos('iOS config', ios.infoPlist);
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Permissions: as listed.');
