// Extends app.json with values that must not be committed.
// react-native-maps on Android needs a Google Maps API key; provide it via the
// GOOGLE_MAPS_API_KEY environment variable (e.g. an EAS secret) at build time.
module.exports = ({ config }) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  return {
    ...config,
    extra: {
      ...config.extra,
      // Expo strips android.config from the runtime manifest, so expose only
      // whether a key exists; RouteMap uses it to avoid the no-key crash.
      googleMapsConfigured: Boolean(apiKey),
    },
    android: {
      ...config.android,
      config: {
        ...config.android?.config,
        ...(apiKey ? { googleMaps: { apiKey } } : {}),
      },
    },
  };
};
