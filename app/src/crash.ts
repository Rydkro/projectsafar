import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";
// Crash reports, only from released apps. The address is not a secret: it can only send reports.
// Imported first in index.ts, so it also sees errors while the rest loads
Sentry.init({
  dsn: "https://07f420f00ea58bf89f218b1abb26b5e7@o4512112156999680.ingest.us.sentry.io/4512681806331904",
  enabled: Updates.isEnabled,
  environment: Updates.channel || undefined,
  // Names, numbers, places and trip links stay out of it, as the privacy page says
  sendDefaultPii: false,
  beforeBreadcrumb: ({ category, type, level, timestamp }) => ({
    category,
    type,
    level,
    timestamp,
  }),
});
