// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { ConfigContext, ExpoConfig } from 'expo/config';
import { resolveBrand } from './brands/index';
import {
  androidAppLinkIntentFilters,
  appLinkHosts,
  iosAssociatedDomains,
} from './brands/app-links';

// Release version and native build number. scripts/release.sh sets both from the
// release tag, which matches the EVtivity CSMS version. The stores get the X.Y.Z
// part as the app version and BUILD_NUMBER as the iOS buildNumber and Android
// versionCode (formula in RELEASE.md). Do not edit by hand.
const RELEASE_VERSION = '0.1.57-beta.1';
const BUILD_NUMBER = 157302;
const MARKETING_VERSION = RELEASE_VERSION.split('-')[0];

// Dynamic Expo config. The active brand (ACTIVE_BRAND env, default "default")
// drives the app name, store identifiers, scheme, icons, and the API URL that
// is baked into the JS bundle as EXPO_PUBLIC_API_URL. Operators never edit this
// file; they add a brand under brands/ and set ACTIVE_BRAND.
export default ({ config }: ConfigContext): ExpoConfig => {
  const brand = resolveBrand();

  // iOS App Transport Security blocks plain HTTP to public hosts. When the API
  // URL is a cleartext remote (http, and not a localhost alias), allow that one
  // host. Derived from the API URL so the host is never duplicated.
  const apiHost =
    (process.env.EXPO_PUBLIC_API_URL ?? brand.apiUrl ?? '').match(/^http:\/\/([^/:]+)/i)?.[1] ?? '';
  const isLocalAlias = ['localhost', '127.0.0.1', '10.0.2.2'].includes(apiHost);
  const cleartextException =
    apiHost !== '' && !isLocalAlias
      ? { [apiHost]: { NSExceptionAllowsInsecureHTTPLoads: true, NSIncludesSubdomains: false } }
      : undefined;

  // Portal links (the station QR code, the static charger link) open the app
  // when the brand lists its portal hosts (brands/app-links.js). The portal
  // must serve the two association files; otherwise the phone opens the
  // browser.
  const associatedDomains = iosAssociatedDomains(brand);
  const intentFilters = androidAppLinkIntentFilters(brand);

  // One sentence per use, for every plugin that touches it: the last plugin wins.
  const cameraUse = `${brand.name} uses the camera to scan charger QR codes.`;
  const locationUse = `${brand.name} uses your location to find nearby chargers.`;

  return {
    ...config,
    name: brand.name,
    slug: 'evtivity-mobile-app',
    scheme: brand.scheme,
    version: MARKETING_VERSION,
    orientation: 'portrait',
    icon: brand.icon,
    userInterfaceStyle: 'automatic',
    assetBundlePatterns: ['**/*'],
    ios: {
      bundleIdentifier: brand.iosBundleId,
      buildNumber: String(BUILD_NUMBER),
      supportsTablet: true,
      ...(associatedDomains.length > 0 ? { associatedDomains } : {}),
      infoPlist: {
        NSCameraUsageDescription: cameraUse,
        NSFaceIDUsageDescription: `${brand.name} uses Face ID to unlock the app.`,
        NSLocationWhenInUseUsageDescription: locationUse,
        ITSAppUsesNonExemptEncryption: false,
        NSAppTransportSecurity: {
          NSAllowsLocalNetworking: true,
          ...(cleartextException != null ? { NSExceptionDomains: cleartextException } : {}),
        },
      },
    },
    android: {
      package: brand.androidPackage,
      versionCode: BUILD_NUMBER,
      ...(intentFilters.length > 0 ? { intentFilters } : {}),
      adaptiveIcon: {
        foregroundImage: brand.adaptiveIcon,
        backgroundColor: '#0f172a',
      },
      permissions: [
        'CAMERA',
        'USE_BIOMETRIC',
        'USE_FINGERPRINT',
        'POST_NOTIFICATIONS',
        'ACCESS_COARSE_LOCATION',
        'ACCESS_FINE_LOCATION',
      ],
    },
    plugins: [
      'expo-router',
      'expo-asset',
      'expo-secure-store',
      'expo-local-authentication',
      'expo-notifications',
      // The native splash is a solid brand fill; AnimatedSplash draws the mark.
      [
        'expo-splash-screen',
        { image: brand.splash, imageWidth: 200, resizeMode: 'contain', backgroundColor: '#0f172a' },
      ],
      [
        'expo-camera',
        {
          cameraPermission: cameraUse,
          // QR scanning needs video only; never request the microphone.
          microphonePermission: false,
          recordAudioAndroid: false,
        },
      ],
      // The app asks for the location only while it is open. The two "always"
      // texts belong to calls it never makes, but the App Store wants them.
      [
        'expo-location',
        {
          locationWhenInUsePermission: locationUse,
          locationAlwaysAndWhenInUsePermission: locationUse,
          locationAlwaysPermission: locationUse,
        },
      ],
      // Driver avatars: pick one photo from the library. The camera text is the
      // one of the scanner: `cameraPermission: false` would take the camera
      // away from the whole app, the QR scanner included.
      [
        'expo-image-picker',
        {
          photosPermission: `${brand.name} uses your photos only when you choose one as your avatar.`,
          cameraPermission: cameraUse,
          microphonePermission: false,
        },
      ],
      // Props object is required: the Stripe config plugin destructures props
      // and crashes on a bare string. No wallet payments, so Google Pay stays off
      // and no Apple Pay merchant entitlement is added.
      ['@stripe/stripe-react-native', { enableGooglePay: false }],
      // Adyen native SDK: patches AppDelegate (3DS redirect return through the
      // app scheme) and MainActivity (launcher activity, intent handling) and
      // sets a MaterialComponents theme on Android. The Podfile has no
      // use_frameworks!, and no merchantIdentifier: no Apple Pay.
      ['@adyen/react-native', { useFrameworks: false }],
      [
        './plugins/withAppAttest',
        { environment: process.env.EXPO_PUBLIC_APPATTEST_ENV ?? 'development' },
      ],
      // Disable adb backup and strip unused permissions on Android.
      './plugins/withAndroidSecurity',
      // Mirror the iOS cleartext exception on Android: allow HTTP when the API
      // host is a non-local cleartext remote, so release builds can reach it.
      ...(cleartextException != null ? ['./plugins/withAndroidCleartext'] : []),
    ],
    extra: {
      // Full release version, prerelease label included (0.1.38-beta.1). The
      // About screen shows it next to the CSMS version.
      releaseVersion: RELEASE_VERSION,
      brand: {
        name: brand.name,
        slug: brand.slug,
        apiUrl: brand.apiUrl,
        colors: brand.colors,
        termsUrl: brand.termsUrl,
        privacyUrl: brand.privacyUrl,
        languages: brand.languages,
        linkDomains: appLinkHosts(brand),
      },
      ...(brand.easProjectId ? { eas: { projectId: brand.easProjectId } } : {}),
    },
    experiments: { typedRoutes: true },
  };
};
