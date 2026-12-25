// Build-time app config on top of app.json.
// Test builds (GitHub APK) keep the test ID org.zeroplasticmovement.volunteer, so they install
// next to the current store app. Store builds (EAS, APP_VARIANT=store) use the IDs of the
// existing ZeroPlastic store listings (App Store id6450773604 and Play, both lk.zeroplastic,
// live version 1.1.1), so they replace that app as a normal update.
const STORE = {
  iosBundleId: process.env.STORE_IOS_BUNDLE_ID || 'lk.zeroplastic',
  androidPackage: process.env.STORE_ANDROID_PACKAGE || 'lk.zeroplastic',
  // Must be higher than the version now live in the stores.
  version: process.env.STORE_APP_VERSION || '2.0.2',
  // Play needs a higher version code than the live 1.1.1 (14). EAS keeps counting up from here.
  androidVersionCode: Number(process.env.STORE_ANDROID_VERSION_CODE || 100),
  // Google OAuth Android client for lk.zeroplastic (Play app-signing SHA-1). Not secret.
  googleAndroidClientId: '198502557044-0u348df53v1ovkg6smljhs2uh2utocfi.apps.googleusercontent.com',
};

// Google sign-in returns to <package>:/oauthredirect, so Android must accept the package name
// as a link scheme (iOS adds the bundle ID as a scheme on its own).
function withPackageScheme(config) {
  const android = config.android || {};
  const scheme = [].concat(android.scheme || [], android.package ? [android.package] : []);
  return { ...config, android: { ...android, scheme } };
}

module.exports = ({ config }) => {
  if (process.env.APP_VARIANT !== 'store') return withPackageScheme(config);
  const extra = config.extra || {};
  return withPackageScheme({
    ...config,
    version: STORE.version || config.version,
    ios: { ...config.ios, bundleIdentifier: STORE.iosBundleId },
    android: { ...config.android, package: STORE.androidPackage, versionCode: STORE.androidVersionCode },
    extra: { ...extra, googleClientIds: { ...extra.googleClientIds, android: STORE.googleAndroidClientId } },
  });
};
