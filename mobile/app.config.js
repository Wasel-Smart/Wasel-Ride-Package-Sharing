const fs = require('fs');
const path = require('path');

const appConfig = require('./app.json');

const requiredPlugins = [
  '@react-native-community/datetimepicker',
  'expo-splash-screen',
  'expo-status-bar',
  'expo-web-browser',
];

appConfig.expo.plugins = [...(appConfig.expo.plugins || [])];
for (const plugin of requiredPlugins) {
  if (!appConfig.expo.plugins.some((entry) => (Array.isArray(entry) ? entry[0] : entry) === plugin)) {
    appConfig.expo.plugins.push(plugin);
  }
}

// Stripe's config plugin requires an options object. Keep Apple Pay optional
// until the Apple merchant identifier is configured in the build environment.
appConfig.expo.plugins = appConfig.expo.plugins.map((entry) => {
  if ((Array.isArray(entry) ? entry[0] : entry) !== '@stripe/stripe-react-native') return entry;
  return ['@stripe/stripe-react-native', {
    merchantIdentifier: process.env.EXPO_PUBLIC_STRIPE_MERCHANT_ID || '',
  }];
});
if (!appConfig.expo.plugins.some((entry) => (Array.isArray(entry) ? entry[0] : entry) === '@stripe/stripe-react-native')) {
  appConfig.expo.plugins.push(['@stripe/stripe-react-native', {
    merchantIdentifier: process.env.EXPO_PUBLIC_STRIPE_MERCHANT_ID || '',
  }]);
}

const googleServicesPath = path.join(__dirname, 'google-services.json');

if (fs.existsSync(googleServicesPath)) {
  appConfig.expo.android = {
    ...appConfig.expo.android,
    googleServicesFile: './google-services.json',
  };
}

// Ensure EAS project ID is explicitly propagated.
// Set EAS_PROJECT_ID in EAS Secrets / CI environment — never hardcode it here.
// If the env var is absent the build will still proceed but EAS services
// (OTA updates, push tokens) will not resolve the project correctly.
const easProjectId = process.env.EAS_PROJECT_ID || appConfig.expo?.extra?.eas?.projectId;
if (!easProjectId && process.env.NODE_ENV !== 'test') {
  console.warn(
    '[app.config] EAS_PROJECT_ID is not set. ' +
    'Push notifications and OTA updates will not work correctly. ' +
    'Set this variable in EAS Secrets or your CI environment.',
  );
}

appConfig.expo.extra = {
  ...appConfig.expo.extra,
  eas: {
    ...(appConfig.expo.extra && appConfig.expo.extra.eas),
    projectId: easProjectId ?? undefined,
  },
};

module.exports = appConfig;

