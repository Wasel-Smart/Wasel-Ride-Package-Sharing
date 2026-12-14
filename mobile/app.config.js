const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const appConfig = { ...config };

  // Sentry's native build plugin is required for native crash reporting and
  // source-map upload configuration. Keep it idempotent for dynamic app config.
  appConfig.plugins = Array.isArray(appConfig.plugins) ? [...appConfig.plugins] : [];
  if (!appConfig.plugins.includes('@sentry/react-native')) {
    appConfig.plugins.push('@sentry/react-native');
  }

  if (!appConfig.plugins.includes('./plugins/withFirebaseNotificationColorOverride')) {
    // Config mods run in reverse registration order, so register this first
    // to apply the manifest tools:replace after expo-notifications writes it.
    appConfig.plugins.unshift('./plugins/withFirebaseNotificationColorOverride');
  }

  const stripeMerchantIdentifier =
    process.env.EXPO_PUBLIC_STRIPE_MERCHANT_ID || 'merchant.jo.wasel';
  appConfig.plugins = appConfig.plugins.filter(plugin =>
    Array.isArray(plugin) ? plugin[0] !== '@stripe/stripe-react-native' : plugin !== '@stripe/stripe-react-native',
  );
  appConfig.plugins.push([
    '@stripe/stripe-react-native',
    { merchantIdentifier: stripeMerchantIdentifier },
  ]);

  const googleServicesPath = path.join(__dirname, 'google-services.json');
  if (fs.existsSync(googleServicesPath)) {
    appConfig.android = {
      ...appConfig.android,
      googleServicesFile: './google-services.json',
    };
  }

  // Ensure EAS project ID is explicitly propagated.
  // Set EAS_PROJECT_ID in EAS Secrets / CI environment — never hardcode it here.
  // If the env var is absent the build will still proceed but EAS services
  // (OTA updates, push tokens) will not resolve the project correctly.
  const easProjectId = process.env.EAS_PROJECT_ID || appConfig.extra?.eas?.projectId;
  if (!easProjectId && process.env.NODE_ENV !== 'test') {
    console.warn(
      '[app.config] EAS_PROJECT_ID is not set. ' +
      'Push notifications and OTA updates will not work correctly. ' +
      'Set this variable in EAS Secrets or your CI environment.',
    );
  }

  appConfig.extra = {
    ...appConfig.extra,
    eas: {
      ...(appConfig.extra?.eas),
      projectId: easProjectId ?? undefined,
    },
  };

  return appConfig;
};

