// Build-time app config on top of app.json.
// Test builds (GitHub APK) keep the test ID org.zeroplasticmovement.volunteer, so they install
// next to the current store app. Store builds (EAS, APP_VARIANT=store) use the IDs of the
// existing Zero Plastic store listings, so they replace that app as a normal update.
const STORE = {
  iosBundleId: process.env.STORE_IOS_BUNDLE_ID || 'org.zeroplasticmovement.volunteer',
  androidPackage: process.env.STORE_ANDROID_PACKAGE || 'org.zeroplasticmovement.volunteer',
  // Must be higher than the version now live in the stores.
  version: process.env.STORE_APP_VERSION || undefined,
};

module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'store') return config;
  return {
    ...config,
    version: STORE.version || config.version,
    ios: { ...config.ios, bundleIdentifier: STORE.iosBundleId },
    android: { ...config.android, package: STORE.androidPackage },
  };
};
