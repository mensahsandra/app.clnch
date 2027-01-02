import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'CLNCH',
  slug: 'clnch',
  owner: 'coreaxis-hq',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  scheme: 'clnch',
  userInterfaceStyle: 'light',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'tech.clnch.app',
  },
  android: {
    package: 'tech.clnch.app',
    adaptiveIcon: {
      backgroundColor: '#FDFBF7',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    permissions: ['POST_NOTIFICATIONS'],
    intentFilters: [
      {
        action: 'SEND',
        category: ['DEFAULT'],
        data: [{ mimeType: 'text/plain' }, { mimeType: 'image/*' }],
      },
    ],
  },
  web: {
    bundler: 'metro',
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-dev-client',
    'expo-secure-store',
    'expo-web-browser',
    'expo-splash-screen',
    'expo-status-bar',
    [
      'expo-notifications',
      {
        color: '#F47316',
      },
    ],
    [
      'expo-share-intent',
      {
        androidIntentFilters: ['text/*', 'image/*'],
        androidMultiIntentFilters: ['image/*'],
      },
    ],
  ],
  extra: {
    eas: {
      projectId: process.env.EAS_PROJECT_ID || 'ce3372ee-3315-4340-ad9e-cb17fad748f6',
    },
  },
};

export default config;
