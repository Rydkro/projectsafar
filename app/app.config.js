// A store build without these would install fine and then never connect or show a map
if (process.env.EAS_BUILD_PROFILE) {
  if (!process.env.EXPO_PUBLIC_API_URL?.startsWith("https://"))
    throw Error("Set EXPO_PUBLIC_API_URL to your https:// server");
  if (!process.env.GOOGLE_ANDROID_KEY && !process.env.GOOGLE_IOS_KEY)
    throw Error("Set GOOGLE_ANDROID_KEY or GOOGLE_IOS_KEY");
}
module.exports = {
  name: "Rydkro",
  slug: "rydkro",
  version: "0.1.0",
  orientation: "portrait",
  scheme: "rydkro",
  userInterfaceStyle: "light",
  icon: "./assets/icon.png",
  extra: { eas: { projectId: process.env.EXPO_PUBLIC_PROJECT_ID } },
  android: {
    googleServicesFile: process.env.GOOGLE_SERVICES_FILE || undefined,
    package: "in.rydkro.app",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#000000",
    },
    config: { googleMaps: { apiKey: process.env.GOOGLE_ANDROID_KEY || "" } },
  },
  ios: {
    bundleIdentifier: "in.rydkro.app",
    config: { googleMapsApiKey: process.env.GOOGLE_IOS_KEY || "" },
    infoPlist: {
      NSLocalNetworkUsageDescription:
        "Connect to your ride server during local testing.",
    },
  },
  plugins: [
    [
      "expo-notifications",
      {
        defaultChannel: "rides",
        sounds: ["./src/request.wav"],
        icon: "./assets/notification-icon.png",
        color: "#ffb51b",
      },
    ],
    [
      "expo-audio",
      {
        microphonePermission: false,
        recordAudioAndroid: false,
        // On unless refused, and both stores ask why. The app only rings while it is open
        enableBackgroundPlayback: false,
      },
    ],
    "expo-secure-store",
    "expo-font",
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "Use your location for pickups and to show your position during rides.",
        // Also on unless refused, and not used
        motionUsagePermission: false,
        locationFullAccuracyPermission: false,
        // Lets riders stay on the map while they follow directions in another app
        isAndroidForegroundServiceEnabled: true,
        isIosBackgroundLocationEnabled: true,
      },
    ],
    [
      "expo-build-properties",
      {
        android: {
          usesCleartextTraffic: process.env.LOCAL_HTTP === "1",
          // shortcut: a bigger download. Expo 58 strips unused native code by default, and react-native-maps
          // then crashes on launch. Turn it on after testing a stripped build, push included, on a real phone
          enableMinifyInReleaseBuilds: false,
        },
      },
    ],
  ],
};
