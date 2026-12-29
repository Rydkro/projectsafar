// Marks every bundle with an ID, so Sentry can match a crash to its source map
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
module.exports = getSentryExpoConfig(__dirname);
