// Build-time app config on top of app.json.
// Test builds (GitHub APK) keep the test ID org.zeroplasticmovement.volunteer, so they install
// next to the current store app. Store builds (EAS, APP_VARIANT=store) use the IDs of the
// existing ZeroPlastic store listings (App Store id6450773604 and Play, both lk.zeroplastic,
// live version 1.1.1), so they replace that app as a normal update.
const STORE = {
  iosBundleId: process.env.STORE_IOS_BUNDLE_ID || 'lk.zeroplastic',
  androidPackage: process.env.STORE_ANDROID_PACKAGE || 'lk.zeroplastic',
  // Must be higher than the version now live in the stores.
  version: process.env.STORE_APP_VERSION || '2.0.0',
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
