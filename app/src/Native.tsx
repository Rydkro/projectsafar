import React, { useState, useEffect, useMemo } from "react";
import {
  View,
  Keyboard,
  ActivityIndicator,
  Linking,
  ScrollView,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import {
  useFonts,
  Manrope_500Medium,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from "@expo-google-fonts/manrope";
import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { Avoid, Btn, Guard, s, T, Field, Otp, Row } from "./UI";
import { Rise, Scene, away } from "./Motion";
import { Mark, orange, muted, red, saffron } from "./Art";
import { post, Client, Point } from "./data";
import Mobile from "./Mobile";
const base = (
  process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8787"
).replace(/\/$/, "");
async function locate() {
  const p = await Location.requestForegroundPermissionsAsync();
  if (!p.granted) throw Error("Location permission required to go online.");
  // Indoors a position may never come, and the screen is blocked until it does
  const { coords } = await Promise.race([
    Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    }),
    new Promise<never>((_, fail) =>
      setTimeout(fail, 10000, Error("No location found. Try again outdoors.")),
    ),
  ]);
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    label: "Current location",
  };
}
const expoGo = Constants.appOwnership === "expo";
const TRACK = "rider-location";
let heard: ((p: Location.LocationObject) => void) | undefined,
  running = false,
  heardAt = 0;
TaskManager.defineTask(TRACK, async ({ data }) => {
  const last = (
    data as { locations?: Location.LocationObject[] } | null
  )?.locations?.slice(-1)[0];
  // iOS ignores timeInterval and reports every second
  if (!last || Date.now() - heardAt < 10000) return;
  heardAt = Date.now();
  heard?.(last);
});
/** Follows the rider. Installed builds keep going while Google Maps or another app is open. */
async function watch(on: (p: Point) => void, fail: () => void) {
  const take = ({ coords }: Location.LocationObject) => {
    if (coords.accuracy != null && coords.accuracy > 100) fail();
    else
      on({
        lat: coords.latitude,
        lng: coords.longitude,
        label: "Rider location",
      });
  };
  if (expoGo) {
    const sub = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.High,
        distanceInterval: 150,
        timeInterval: 4000,
      },
      take,
      fail,
    );
    return () => sub.remove();
  }
  heard = take;
  heardAt = 0;
  if (!running) {
    await Location.startLocationUpdatesAsync(TRACK, {
      accuracy: Location.Accuracy.High,
      // The server drops a rider after 45 seconds of silence, even one waiting at a stand
      timeInterval: 15000,
      distanceInterval: 0,
      activityType: Location.ActivityType.AutomotiveNavigation,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "You’re online",
        notificationBody:
          "Rydkro is sharing your location for rides. Go offline to stop.",
        notificationColor: saffron,
        killServiceOnDestroy: true,
      },
    });
    running = true;
  }
  return () => {
    if (heard !== take) return;
    heard = undefined;
    // Going from waiting to a trip watches again at once, and Android refuses a restart from the background
    setTimeout(() => {
      if (heard || !running) return;
      running = false;
      Location.stopLocationUpdatesAsync(TRACK).catch(() => {});
    }, 300);
  };
}
async function enable() {
  if (expoGo) throw Error("Push requires a development build.");
  const N = await import("expo-notifications");
  // The open app rings and lists updates by itself, so a push on top would ring twice
  N.setNotificationHandler(null);
  await N.setNotificationChannelAsync("rides", {
    name: "Ride updates",
    importance: N.AndroidImportance.HIGH,
  });
  await N.setNotificationChannelAsync("requests", {
    name: "Incoming rides",
    importance: N.AndroidImportance.MAX,
    sound: "request.wav",
    vibrationPattern: [0, 300, 300, 300],
  });
  const auth = await N.requestPermissionsAsync();
  if (!auth.granted) throw Error("Allow notifications in system settings.");
  const projectId =
    Constants.easConfig?.projectId || process.env.EXPO_PUBLIC_PROJECT_ID;
  if (!projectId) throw Error("Missing EAS project ID.");
  return (await N.getExpoPushTokenAsync({ projectId })).data;
}
function Shell() {
  const insets = useSafeAreaInsets();
  const [fonts, fontError] = useFonts({
    Medium: Manrope_500Medium,
    Bold: Manrope_700Bold,
    Heavy: Manrope_800ExtraBold,
  });
  const [test, setTest] = useState({ id: "", code: "" });
  const [token, setToken] = useState(""),
    [demo, setDemo] = useState<boolean>(),
    [support, setSupport] = useState<string>(),
    [error, err] = useState(""),
    [busy, wait] = useState(false),
    [phone, number] = useState(""),
    [sent, otp] = useState(false),
    [code, pin] = useState(""),
    [name, rename] = useState(""),
    [initialRider, mode] = useState(false),
    [leaving, leave] = useState(false),
    [naming, askName] = useState(false);
  function clear() {
    setToken("");
    SecureStore.deleteItemAsync("session");
    otp(false);
    pin("");
  }
  async function init() {
    err("");
    wait(true);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const response = await fetch(base + "/api/status", {
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (!response.ok) throw Error();
      const config = await response.json();
      setDemo(config.demo);
      setSupport(config.support);
      const old = await SecureStore.getItemAsync("session");
      if (old) {
        const saved = JSON.parse(old);
        if (saved.host === base) {
          try {
            await post(base, saved.token)({ op: "snapshot" });
            setToken(saved.token);
          } catch (e: any) {
            // Only an ended session signs out; the home screen retries anything else
            if (e.message === "Sign in again") clear();
            else setToken(saved.token);
          }
        }
      }
    } catch {
      err("Couldn’t reach the ride server. Check your connection.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    init();
  }, []);
  const client = useMemo<Client>(
    () => ({
      demo: !!demo,
      initialRider,
      locate,
      watch,
      enable,
      site: base,
      support,
      ask: post(base, token),
      logout: () => {
        post(base, token)({ op: "logout" }).catch(() => {});
        clear();
      },
    }),
    [token, demo, support, initialRider],
  );
  async function login(id?: string, typed = code) {
    if (busy || leaving) return;
    err("");
    if (id) setTest({ id, code: "" });
    try {
      if (!demo && !sent && phone.length !== 10)
        throw Error("Enter your 10-digit mobile number");
      if (sent && typed.length !== 6) throw Error("Enter all 6 digits");
      if (naming && !name.trim()) throw Error("Enter your name to continue");
      wait(true);
      const data = await post(
        base,
        "",
        "session",
      )(
        demo
          ? {
              mode: sent ? "test-verify" : "test-send",
              id: id || test.id,
              code: typed,
            }
          : { mode: sent ? "verify" : "send", name, phone, code: typed },
      );
      if (!data.token) {
        if (demo && id) setTest({ id, code: data.test_code });
        otp(true);
        return;
      }
      await SecureStore.setItemAsync(
        "session",
        JSON.stringify({ host: base, token: data.token }),
      );
      mode(false);
      Keyboard.dismiss();
      leave(true);
      await away();
      setToken(data.token);
      leave(false);
      askName(false);
    } catch (e: any) {
      // The code is right but this phone has no account yet
      if (!demo && e.message === "Enter your name" && !naming) {
        askName(true);
        return;
      }
      if (naming && name.trim()) {
        askName(false);
        pin("");
      }
      if (e.message.startsWith("Wrong")) pin("");
      // A code sent earlier still works, so let them enter it
      if (!demo && e.message === "Wait a minute before requesting another code")
        otp(true);
      err(e.message);
    } finally {
      wait(false);
    }
  }
  if ((!fonts && !fontError) || (!error && demo === undefined))
    return (
      <View style={[s.wrap, s.center, { gap: 20 }]}>
        <Mark size={74} />
        <ActivityIndicator color={orange} />
      </View>
    );
  if (token)
    return <Mobile client={client} top={insets.top} bottom={insets.bottom} />;
  const step =
    demo === undefined ? "offline" : naming ? "name" : sent ? "code" : "start";
  const words = {
    offline: ["Can’t connect", "Check your internet, then try again."],
    name: ["What’s your name?", "Riders see it when they pick you up."],
    code: [
      "Enter your code",
      demo
        ? `Local OTP for ${test.id} · ${test.code}`
        : `Sent by SMS to +91 ${phone}`,
    ],
    start: demo
      ? ["Choose a test account", "Local demo · Sample locations and payments"]
      : ["Let’s get moving", "Sign in or sign up with your mobile number."],
  }[step];
  function restart() {
    askName(false);
    otp(false);
    pin("");
    err("");
  }
  return (
    <Avoid>
      <ScrollView
        style={s.wrap}
        contentContainerStyle={{
          paddingTop: insets.top + 18,
          paddingBottom: insets.bottom + 30,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[s.center, { flexDirection: "row", gap: 11 }]}
        >
          <Rise pop>
            <Mark size={46} />
          </Rise>
          <Row g={0}>
            {[..."Rydkro"].map((letter, i) => (
              <Rise key={i} i={i + 2}>
                <T b={800} n={36}>
                  {letter}
                </T>
              </Rise>
            ))}
          </Row>
        </View>
        <Scene mode={leaving ? "go" : "ride"} />
        <View key={step} style={{ padding: 24, gap: 14 }}>
          <Rise>
            <T b={800} n={30}>
              {words[0]}
            </T>
          </Rise>
          <Rise i={1}>
            <T n={16} c={muted}>
              {words[1]}
            </T>
          </Rise>
          {step === "offline" ? (
            <Btn title="Try again" loading={busy} on={init} arrow />
          ) : step === "code" ? (
            <>
              <Rise i={2} style={{ paddingVertical: 6 }}>
                <Otp
                  value={code}
                  wrong={/^(Wrong|Enter)/.test(error)}
                  on={(v) => {
                    pin(v);
                    err("");
                    if (v.length === 6 && !busy) login(undefined, v);
                  }}
                />
              </Rise>
              <Rise i={3} style={{ gap: 12 }}>
                <Btn
                  title="Verify and continue"
                  loading={busy || leaving}
                  on={() => login()}
                  arrow
                />
                <Btn
                  title={
                    demo
                      ? "Change account or resend"
                      : "Change number or resend"
                  }
                  soft
                  on={() => busy || leaving || restart()}
                />
              </Rise>
            </>
          ) : step === "name" ? (
            <Rise i={2} style={{ gap: 12 }}>
              <Field
                autoFocus
                placeholder="Your full name"
                autoComplete="name"
                autoCapitalize="words"
                maxLength={80}
                value={name}
                onChangeText={rename}
                onSubmitEditing={() => login()}
              />
              <Btn
                title="Start riding"
                loading={busy || leaving}
                on={() => login()}
                arrow
              />
            </Rise>
          ) : demo ? (
            [
              ["customer", "Customer · Yash"],
              ["rider", "Bike · Aman"],
              ["second", "Bike · Nikhil"],
              ["new", "Ravi · Test approval"],
              ["auto", "Auto · Karan"],
              ["cab", "Cab · Meera"],
            ].map(([id, title], i) => (
              <Rise key={id} i={i + 2}>
                <Btn
                  title={title}
                  arrow
                  loading={busy && test.id === id}
                  on={() => login(id)}
                />
              </Rise>
            ))
          ) : (
            <>
              <Rise i={2}>
                <Field
                  accessibilityLabel="10-digit mobile number"
                  placeholder="10-digit mobile number"
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  value={phone}
                  onChangeText={(v) =>
                    // Autofill adds +91 or a leading 0
                    number(
                      v
                        .replace(/\D/g, "")
                        .replace(/^(91|0)(?=\d{10}$)/, "")
                        .slice(0, 12),
                    )
                  }
                  onSubmitEditing={() => login()}
                />
              </Rise>
              <Rise i={3} style={{ gap: 14 }}>
                <Btn
                  title="Send code"
                  loading={busy}
                  on={() => login()}
                  arrow
                />
                <T n={13} c={muted}>
                  By continuing you agree to our{" "}
                  <T
                    n={13}
                    b={800}
                    style={{ textDecorationLine: "underline" }}
                    on={() => Linking.openURL(base + "/privacy")}
                  >
                    privacy policy
                  </T>
                  .
                </T>
              </Rise>
            </>
          )}
          {!!error && step !== "offline" && (
            <Rise key={error}>
              <T c={red} b={700}>
                {error}
              </T>
            </Rise>
          )}
        </View>
      </ScrollView>
    </Avoid>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Guard>
        <Shell />
      </Guard>
    </SafeAreaProvider>
  );
}
