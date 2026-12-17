import type { ConfigContext, ExpoConfig } from 'expo/config';

import {
  assertDemoModeMatchesAppVariant,
  buildIosInfoPlist,
  getAppVariantIdentity,
  parseAppVariant,
  requireProductionReleaseEnv,
} from './config/buildConfig.ts';

const BRAND_IVORY = '#FFFCF3';
const BRAND_NIGHT = '#06291F';
const BRAND_FOREST = '#06452D';

const CAMERA_USAGE_DESCRIPTION = 'Trail Monitor Tags uses the camera to scan rider QR tags.';
// Declares the data the app handles for the App Store privacy report (kept in line with the App Store
// Connect label): scanner ID, and rider / emergency-contact name and phone. Merged with the template's
// NSPrivacyAccessedAPITypes by the Expo prebuild, not replacing them.
const COLLECTED_DATA_TYPES_FOR_APP_FUNCTIONALITY = [
  'NSPrivacyCollectedDataTypeDeviceID',
  'NSPrivacyCollectedDataTypeName',
  'NSPrivacyCollectedDataTypePhoneNumber',
].map((collectedDataType) => ({
  NSPrivacyCollectedDataType: collectedDataType,
  NSPrivacyCollectedDataTypeLinked: true,
  NSPrivacyCollectedDataTypeTracking: false,
  NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality'],
}));

const FACE_ID_USAGE_DESCRIPTION =
  'Trail Monitor Tags uses Face ID to unlock the app and protect rider emergency details.';

export default ({ config }: ConfigContext): ExpoConfig => {
  const appVariant = parseAppVariant(process.env.APP_VARIANT);
  assertDemoModeMatchesAppVariant(appVariant, process.env.EXPO_PUBLIC_DEMO_MODE);
  const appVariantIdentity = getAppVariantIdentity(appVariant);
  const { appleTeamId, iosBuildNumber } = requireProductionReleaseEnv(appVariant, {
    APPLE_TEAM_ID: process.env.APPLE_TEAM_ID,
    IOS_BUILD_NUMBER: process.env.IOS_BUILD_NUMBER,
    EXPO_PUBLIC_API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL,
  });

  // Prebuild auto-applies expo-dev-client whenever it is installed, so it is listed explicitly to
  // keep its "exp+" launcher URL scheme out of the Release (e2e and production) builds.
  const isDevelopmentVariant = appVariant === 'development';

  return {
    ...config,
    name: 'Trail Monitor Tags',
    slug: 'trail-monitor-tags',
    scheme: appVariantIdentity.urlScheme,
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    userInterfaceStyle: 'automatic',
    ios: {
      bundleIdentifier: appVariantIdentity.iosBundleIdentifier,
      buildNumber: iosBuildNumber,
      appleTeamId,
      supportsTablet: false,
      privacyManifests: { NSPrivacyCollectedDataTypes: COLLECTED_DATA_TYPES_FOR_APP_FUNCTIONALITY },
      infoPlist: {
        CFBundleDisplayName: appVariantIdentity.displayName,
        // Lets <StatusBar style> (expo-status-bar) control the text colour: with the default (true) iOS
        // ignores it and the status bar text is black on the Forest header.
        UIViewControllerBasedStatusBarAppearance: false,
        ...buildIosInfoPlist(appVariant, process.env.EXPO_PUBLIC_API_BASE_URL),
      },
    },
    android: {
      package: appVariantIdentity.androidPackageName,
      adaptiveIcon: {
        backgroundColor: BRAND_FOREST,
        foregroundImage: './assets/images/android-icon-foreground.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
    },
    plugins: [
      'expo-router',
      [
        'expo-camera',
        {
          cameraPermission: CAMERA_USAGE_DESCRIPTION,
          microphonePermission: false,
          recordAudioAndroid: false,
        },
      ],
      ['expo-sqlite', { useSQLCipher: true }],
      ['expo-local-authentication', { faceIDPermission: FACE_ID_USAGE_DESCRIPTION }],
      ['expo-secure-store', { faceIDPermission: FACE_ID_USAGE_DESCRIPTION }],
      // Only short feedback sounds are played in the foreground: no recording, no background audio.
      [
        'expo-audio',
        {
          microphonePermission: false,
          recordAudioAndroid: false,
          enableBackgroundPlayback: false,
          enableBackgroundRecording: false,
        },
      ],
      [
        'expo-splash-screen',
        {
          image: './assets/images/splash-symbol-light.png',
          imageWidth: 120,
          resizeMode: 'contain',
          backgroundColor: BRAND_IVORY,
          dark: {
            image: './assets/images/splash-symbol-dark.png',
            backgroundColor: BRAND_NIGHT,
          },
        },
      ],
      ['expo-dev-client', { addGeneratedScheme: isDevelopmentVariant }],
    ],
  };
};
