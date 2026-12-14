const { withAndroidManifest } = require('@expo/config-plugins');

const FIREBASE_NOTIFICATION_COLOR =
  'com.google.firebase.messaging.default_notification_color';
const TOOLS_NAMESPACE = 'http://schemas.android.com/tools';

/**
 * Expo Notifications sets Wasel's branded FCM notification color in the app
 * manifest. Firebase Messaging also declares a default in its library
 * manifest, so Android requires an explicit tools:replace on the app value.
 */
module.exports = function withFirebaseNotificationColorOverride(config) {
  return withAndroidManifest(config, config => {
    const manifest = config.modResults.manifest;
    const application = manifest.application?.[0];
    const notificationColor = application?.['meta-data']?.find(
      item => item.$?.['android:name'] === FIREBASE_NOTIFICATION_COLOR,
    );

    if (notificationColor) {
      manifest.$ ??= {};
      manifest.$['xmlns:tools'] ??= TOOLS_NAMESPACE;
      notificationColor.$ ??= {};

      const replacements = (notificationColor.$['tools:replace'] ?? '')
        .split(',')
        .map(value => value.trim())
        .filter(Boolean);

      if (!replacements.includes('android:resource')) {
        replacements.push('android:resource');
      }

      notificationColor.$['tools:replace'] = replacements.join(',');
    }

    return config;
  });
};
