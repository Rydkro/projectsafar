const { createHash } = require("node:crypto");
const { existsSync, readFileSync, readdirSync, statSync } = require("node:fs");
const { join } = require("node:path");

// The app's ID on our update server, as prod/ota.sh setup prints it
const otaApp = "79a5e2eb-821b-4947-bac2-6d9e8dcfb974";
const certificate = "./certs/ota.pem";
const hasCertificate = existsSync(join(__dirname, certificate));

// Apps in use whose native code is the same as that of the runtime named here, so they still take its updates.
// The next native change gives another runtime, which ends this by itself. Then empty it: {}
const installed = {
  a796df877187: { android: "b1e991f6cd0e", ios: "29e2d98057bc" },
};

// Names what is built into the app, so an update only reaches phones that can run it. GitHub, Expo and a PC must
// all get the same value. So it uses files in git only, without line endings, and not Expo's own fingerprint,
// which changes with keys in the environment.
function runtime() {
  const read = (file) =>
    readFileSync(join(__dirname, file), "latin1").replaceAll("\r", "");
  const packages = Object.entries(
    JSON.parse(read("package-lock.json")).packages,
  )
    .filter(([path, { dev }]) => path && !dev)
    .map(([path, { version }]) => path.split("node_modules/").pop() + version);
  const inside = (folder) =>
    existsSync(join(__dirname, folder))
      ? readdirSync(join(__dirname, folder), { recursive: true })
          .map((file) => folder + "/" + file.replaceAll("\\", "/"))
          // Made by builds
          .filter((file) => !/\/(build|\.gradle|\.cxx)(\/|$)/.test(file))
      : [];
  const named = read("app.config.js").matchAll(/"\.\/([^"]+)"/g);
  const files = [
    ...[...named].map((match) => match[1]),
    ...inside("modules"),
    ...inside("patches"),
    ...inside("plugins"),
  ].filter((file) =>
    statSync(join(__dirname, file), { throwIfNoEntry: false })?.isFile(),
  );
  const { expo } = JSON.parse(read("package.json"));
  const hash = createHash("sha256")
    .update(packages.sort().join("\n"))
    .update(JSON.stringify(expo?.autolinking ?? null));
  for (const file of ["app.config.js", ...files.sort()]) {
    // Or adding a runtime to the list would change it
    const text = read(file).replace(/^const installed = [^;]*;$/m, "");
    hash.update(`\n${file}\n${text}`, "latin1");
  }
  return hash.digest("hex").slice(0, 12);
}
const current = runtime();

// A store build without these would install fine and then never connect, show a map or update
if (process.env.EAS_BUILD_PROFILE) {
  if (!hasCertificate)
    throw Error("app/certs/ota.pem is missing. prod/ota.sh setup makes it");
  for (const name of ["EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_SITE_URL"])
    if (!process.env[name]?.startsWith("https://"))
      throw Error(`Set ${name} to an https:// address`);
  if (!process.env.GOOGLE_ANDROID_KEY && !process.env.GOOGLE_IOS_KEY)
    throw Error("Set GOOGLE_ANDROID_KEY or GOOGLE_IOS_KEY");
}
module.exports = {
  name: "Rydkro",
  slug: "rydkro",
  // Apple refuses a second release with the same version, so a store build from GitHub ends it with the number of
  // that run (.github/release.sh). Raising the 1.0 here makes a new build
  version: `1.0.${process.env.VERSION_PATCH || 0}`,
  orientation: "portrait",
  scheme: "rydkro",
  userInterfaceStyle: "light",
  icon: "./assets/icon.png",
  // Asks for an update when the app opens and starts it at the next opening, so it never interrupts a ride
  updates: {
    url: process.env.OTA_URL || "https://rydkroupdates.villkro.in/manifest",
    // Or a local build would replace itself with the released app
    enabled: !!(process.env.EAS_BUILD_PROFILE || process.env.OTA_URL),
    requestHeaders: {
      "expo-channel-name": process.env.RELEASE_CHANNEL || "internal",
      "expo-app-id": otaApp,
    },
    ...(hasCertificate && {
      codeSigningCertificate: certificate,
      codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
    }),
  },
  extra: {
    eas: { projectId: "d632fd98-309a-4ead-a27f-8a471489040b" },
    // Google Maps closes the app when its key is missing, so a local build without one draws the map itself
    maps: {
      android: !!process.env.GOOGLE_ANDROID_KEY,
      ios: !!process.env.GOOGLE_IOS_KEY,
    },
  },
  // GOOGLE_ANDROID_KEY and GOOGLE_SERVICES_FILE are built in, and a change of them on Expo does not start a build.
  // Raise the 1.0 above, or phones keep the old values
  android: {
    googleServicesFile: process.env.GOOGLE_SERVICES_FILE || undefined,
    package: "in.rydkro.app",
    runtimeVersion: installed[current]?.android ?? current,
    // Behind every screen. Seen only while the app opens, when white would flash before the dark splash
    backgroundColor: "#000000",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#000000",
    },
    config: { googleMaps: { apiKey: process.env.GOOGLE_ANDROID_KEY || "" } },
  },
  ios: {
    bundleIdentifier: "in.rydkro.app",
    runtimeVersion: installed[current]?.ios ?? current,
    // Only normal https, so Apple needs no export papers
    config: { usesNonExemptEncryption: false },
    infoPlist: {
      NSLocalNetworkUsageDescription:
        "Connect to your ride server during local testing.",
    },
  },
  plugins: [
    [
      "react-native-maps",
      {
        // Not in ios.config: Expo then asks for a pod that react-native-maps no longer has, and the build fails
        iosGoogleMapsApiKey: process.env.GOOGLE_IOS_KEY,
        // Also in android.config above. Each of the two removes the key when only the other has it
        androidGoogleMapsApiKey: process.env.GOOGLE_ANDROID_KEY,
      },
    ],
    [
      "expo-splash-screen",
      // Empty: the logo appears in Launch.tsx, and without a picture Android would show the app icon
      {
        image: "./assets/splash.png",
        backgroundColor: "#000000",
      },
    ],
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
    // Not used, and Apple asks why. The same goes for the two "always" texts of expo-location
    ["expo-secure-store", { faceIDPermission: false }],
    "expo-font",
    [
      "@sentry/react-native/expo",
      {
        url: "https://sentry.io/",
        organization: "villkro",
        project: "rydkro-app",
      },
    ],
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "Use your location for pickups and to show your position during rides.",
        locationAlwaysAndWhenInUsePermission: false,
        locationAlwaysPermission: false,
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
