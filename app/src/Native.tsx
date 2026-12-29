import React, { useState, useEffect, useMemo } from "react";
import {
  View,
  Keyboard,
  ActivityIndicator,
  Linking,
  ScrollView,
  BackHandler,
  Pressable,
  StyleSheet,
  AppState,
  Platform,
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
import { requireOptionalNativeModule } from "expo";
import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { Avoid, Btn, Guard, s, T, Field, Otp, Row } from "./UI";
import { ChevronDown, Check } from "./Icons";
import { Rise, away } from "./Motion";
import { Space, Glass } from "./Space";
import { Launch } from "./Launch";
import { saffron } from "./Art";
import { OFFLINE, post, SLOW, Client, Need, Point } from "./data";
import Mobile from "./Mobile";
const base = (
  process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8787"
).replace(/\/$/, "");
// The pages people open in a browser. Locally the API serves them itself
const site = (process.env.EXPO_PUBLIC_SITE_URL || base).replace(/\/$/, "");
const fail = (why: string): never => {
  throw Error(why);
};
async function locate() {
  // Asking again opens a window of Android's, even when it is allowed already
  let p = await Location.getForegroundPermissionsAsync();
  if (!p.granted) p = await Location.requestForegroundPermissionsAsync();
  if (!p.granted) throw Error("Location permission required to go online.");
  const known = (age: number, requiredAccuracy: number) =>
    Location.getLastKnownPositionAsync({
      maxAge: age * 1000,
      requiredAccuracy,
    }).catch(() => null);
  const { coords } =
    (await known(30, 100)) ||
    // Indoors a new position may never come, and the screen is blocked until it does
    (await Promise.race([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }).catch(() => null),
      new Promise<null>((done) => setTimeout(done, 8000, null)),
    ])) ||
    (await known(300, 500)) ||
    fail("No location found. Try again outdoors.");
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    label: "Current location",
    rough: p.android?.accuracy === "coarse" || p.ios?.accuracy === "reduced",
  };
}
async function address(p: Point) {
  const [a] = await Location.reverseGeocodeAsync({
    latitude: p.lat,
    longitude: p.lng,
  });
  // A bare house number or a plus code tells a rider nothing
  const parts = [
    a?.name,
    a?.street,
    a?.district,
    a?.city || a?.subregion,
  ].filter((x): x is string => !!x && !/^\d+\w?$|^\w{4,8}\+\w{2,}/.test(x));
  return [...new Set(parts)].slice(0, 3).join(", ");
}
const expoGo = Constants.appOwnership === "expo";
const TRACK = "rider-location";
let heard: ((p: Location.LocationObject) => void) | undefined,
  running = false,
  heardAt = 0;
/** Our own small Android module; iPhones and Expo Go do not have it */
const alert = requireOptionalNativeModule<{
  overlay: () => boolean;
  unrestricted: () => boolean;
  settings: (overlay: boolean) => void;
  open: () => void;
  overLock: (on: boolean) => void;
}>("RiderAlert");
const usable = ({ coords }: Location.LocationObject) =>
  coords.accuracy == null || coords.accuracy <= 100;
const place = ({ coords }: Location.LocationObject): Point => ({
  lat: coords.latitude,
  lng: coords.longitude,
  label: "Rider location",
});
let rang = "",
  opened = 0;
function connect(token: string) {
  const ask = post(base, token);
  return async (v: Record<string, unknown>) => {
    const reply = await ask(v);
    if (v.op === "locate" && reply.ring && reply.ring !== rang) {
      rang = reply.ring;
      if (AppState.currentState !== "active") {
        opened = Date.now();
        alert?.open();
      }
    }
    return reply;
  };
}
type Saved = {
  host: string;
  token: string;
  /** What the server said last time, so the next start need not wait for it */
  demo?: boolean;
  support?: string;
};
const remember = (
  token: string,
  { demo, support }: Pick<Saved, "demo" | "support">,
) =>
  SecureStore.setItemAsync(
    "session",
    JSON.stringify({ host: base, token, demo, support } satisfies Saved),
  );
function untrack() {
  running = false;
  Location.stopLocationUpdatesAsync(TRACK).catch(() => {});
}
TaskManager.defineTask(TRACK, async ({ data }) => {
  const last = (
    data as { locations?: Location.LocationObject[] } | null
  )?.locations?.slice(-1)[0];
  // iOS ignores timeInterval and reports every second
  if (!last || Date.now() - heardAt < (Platform.OS === "ios" ? 10000 : 4000))
    return;
  heardAt = Date.now();
  if (heard) return heard(last);
  // The app was closed while the rider is online
  const saved = JSON.parse((await SecureStore.getItemAsync("session")) || "{}");
  if (saved.host !== base) return untrack();
  if (!usable(last)) return;
  await connect(saved.token)({ op: "locate", pos: place(last) }).then(
    // The open app may have taken over while this was on its way
    (v) => !v.on && !heard && untrack(),
    (e) => e.message === "Sign in again" && untrack(),
  );
});
/** Follows the rider. Installed builds keep going while Google Maps or another app is open. */
async function watch(on: (p: Point) => void, fail: () => void) {
  const take = (l: Location.LocationObject) =>
    usable(l) ? on(place(l)) : fail();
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
  alert?.overLock(true);
  if (!running) {
    await Location.startLocationUpdatesAsync(TRACK, {
      accuracy: Location.Accuracy.High,
      // The answer says if a ride is waiting, and the rider has only 20 seconds to accept it
      timeInterval: 5000,
      distanceInterval: 0,
      activityType: Location.ActivityType.AutomotiveNavigation,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: "You’re online",
        notificationBody:
          "Rydkro is sharing your location for rides. Go offline to stop.",
        notificationColor: saffron,
        // Requests must reach a rider who swiped the app away
        killServiceOnDestroy: false,
      },
    }).catch((e) => {
      // Else an earlier start that still runs would report to this screen even after it is closed
      if (heard === take) heard = undefined;
      throw e;
    });
    running = true;
  }
  return () => {
    if (heard !== take) return;
    heard = undefined;
    // Going from waiting to a trip watches again at once, and Android refuses a restart from the background
    setTimeout(() => {
      // Swiping the app away ends this too, but the rider is still online. The task above asks the server
      if (heard || !running || AppState.currentState !== "active") return;
      alert?.overLock(false);
      untrack();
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
  const projectId = Constants.expoConfig?.extra?.eas.projectId;
  return (await N.getExpoPushTokenAsync({ projectId })).data;
}
async function needs(): Promise<Need[]> {
  const N = await import("expo-notifications");
  const at = await Location.getForegroundPermissionsAsync();
  const list: Need[] = [
    {
      id: "location",
      title: "Precise location",
      why: "Customers see where you are and find you.",
      ok:
        at.granted &&
        at.android?.accuracy !== "coarse" &&
        at.ios?.accuracy !== "reduced",
      fix: async () => {
        if (at.granted || !at.canAskAgain) return Linking.openSettings();
        await Location.requestForegroundPermissionsAsync();
      },
    },
    {
      id: "alerts",
      title: "Notifications",
      why: "You hear a new ride and see payment updates.",
      ok: (await N.getPermissionsAsync()).granted,
      fix: () => {},
    },
  ];
  if (alert)
    list.push(
      {
        id: "overlay",
        title: "Show over other apps",
        why: "Tap Rydkro, then Allow. A new ride then opens by itself, also when the app is closed.",
        ok: alert.overlay(),
        fix: () => alert.settings(true),
      },
      {
        id: "battery",
        title: "No battery limits",
        why: "Tap Battery, then Unrestricted. On Xiaomi, Oppo and Vivo also turn on Autostart.",
        ok: alert.unrestricted(),
        fix: () => alert.settings(false),
      },
    );
  return list;
}
const accounts = [
  ["customer", "Yash", "Customer"],
  ["rider", "Aman", "Bike"],
  ["second", "Nikhil", "Bike"],
  ["new", "Ravi", "Test approval"],
  ["auto", "Karan", "Auto"],
  ["cab", "Meera", "Cab"],
] as const;
const light = "#D8DAEA";
const auth = StyleSheet.create({
  panel: { width: "100%", maxWidth: 448, alignSelf: "center" },
  field: {
    borderRadius: 16,
    backgroundColor: "#080B1F69",
    borderWidth: 1,
    borderColor: "#FFFFFF35",
    paddingHorizontal: 15,
    minHeight: 56,
    justifyContent: "center",
  },
  wordmark: {
    letterSpacing: -3,
    textAlign: "center",
    textShadowColor: "#9893FF48",
    textShadowRadius: 30,
    textShadowOffset: { width: 0, height: 4 },
  },
  link: { paddingVertical: 10 },
});
type Shown = { request: boolean };
function Shell({
  covered,
  show,
}: {
  covered: boolean;
  show: (first: Shown) => void;
}) {
  const insets = useSafeAreaInsets();
  const [account, choose] = useState(0);
  const [picker, expand] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [remaining, setRemaining] = useState(0);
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
  const loading =
    (!fonts && !fontError) || (!token && !error && demo === undefined);
  useEffect(() => {
    if (!token && !loading) show({ request: false });
  }, [token, loading]);
  function clear() {
    setToken("");
    setTest({ id: "", code: "" });
    number("");
    rename("");
    askName(false);
    SecureStore.deleteItemAsync("session");
    otp(false);
    pin("");
  }
  async function init() {
    err("");
    wait(true);
    let saved: Saved | undefined;
    try {
      saved = JSON.parse((await SecureStore.getItemAsync("session")) || "null");
      if (saved?.host !== base) saved = undefined;
      // Someone signed in goes straight to their screen, which itself says when the server is away
      if (saved && saved.demo !== undefined) {
        setDemo(saved.demo);
        setSupport(saved.support);
        setToken(saved.token);
      }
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
      // Not when the session ended while this was on its way
      if (saved && (await SecureStore.getItemAsync("session"))) {
        // Its first request signs out a session that has ended
        setToken(saved.token);
        await remember(saved.token, config);
      }
    } catch {
      if (saved?.demo === undefined)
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
      name: address,
      watch,
      enable,
      needs: expoGo ? undefined : needs,
      ready: (request) => show({ request }),
      site,
      support,
      ask: connect(token),
      logout: () => {
        post(base, token)({ op: "logout" }).catch(() => {});
        clear();
      },
    }),
    [token, demo, support, initialRider],
  );
  useEffect(() => {
    if (!sent || !resendAt) return;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sent, resendAt]);
  useEffect(() => {
    if (token || (!sent && !picker)) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (picker) expand(false);
      else if (!busy && !leaving) restart();
      return true;
    });
    return () => sub.remove();
  }, [token, sent, busy, leaving, picker]);
  async function login(id?: string, typed = code, resend = false) {
    const verifying = sent && !resend;
    if (busy || leaving) return;
    err("");
    if (id && !resend) setTest({ id, code: "" });
    try {
      if (!demo && !sent && phone.length !== 10)
        throw Error("Enter your 10-digit mobile number");
      if (verifying && typed.length !== 6) throw Error("Enter all 6 digits");
      if (naming && !name.trim()) throw Error("Enter your name to continue");
      wait(true);
      const data = await post(
        base,
        "",
        "session",
      )(
        demo
          ? {
              mode: verifying ? "test-verify" : "test-send",
              id: id || test.id,
              code: typed,
            }
          : { mode: verifying ? "verify" : "send", name, phone, code: typed },
      );
      if (!data.token) {
        // A test server without an SMS service answers with the code
        setTest({ id: id || phone, code: data.test_code || "" });
        pin("");
        setResendAt(Date.now() + 60000);
        setRemaining(60);
        otp(true);
        return;
      }
      await remember(data.token, { demo: !!demo, support });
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
      // A name that is refused can be corrected right there
      if (naming && name.trim() && !/name/.test(e.message)) {
        askName(false);
        pin("");
      }
      if (/^(Wrong|Invalid|Expired)/i.test(e.message)) pin("");
      // The reply was lost, so the server may already have replaced the code shown here
      if (resend && [SLOW, OFFLINE].includes(e.message))
        setTest({ id: test.id, code: "" });
      // A code sent earlier still works, so let them enter it
      if (!demo && e.message === "Wait a minute before requesting another code")
        otp(true);
      err(e.message);
    } finally {
      wait(false);
    }
  }
  if (token)
    return loading ? null : (
      <Mobile client={client} top={insets.top} bottom={insets.bottom} />
    );
  const step =
    demo === undefined ? "offline" : naming ? "name" : sent ? "code" : "start";
  const headline = {
    offline: "Can’t connect",
    name: "Your name",
    code: "Enter your code",
    start: demo ? "Sign in" : "Sign in or sign up",
  }[step];
  const selected = accounts[account];
  function restart() {
    askName(false);
    otp(false);
    pin("");
    err("");
    setResendAt(0);
    setRemaining(0);
    rename("");
  }
  const link = (title: string, action: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || leaving}
      onPress={action}
      style={auth.link}
    >
      <T n={14} c="#FFBD81" b={800}>
        {title}
      </T>
    </Pressable>
  );
  return (
    <Avoid>
      <StatusBar style="light" />
      {!(covered && loading) && <Space leaving={leaving} />}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 4,
          paddingBottom: insets.bottom + 20,
          paddingHorizontal: 18,
        }}
      >
        <View
          style={{
            flex: 1.15,
            minHeight: 88,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {fonts && (
            <Rise>
              <T n={76} b={800} style={auth.wordmark} c="white">
                RyD
              </T>
            </Rise>
          )}
        </View>
        {loading ? (
          <View style={{ flex: 1 }}>
            <ActivityIndicator color={saffron} />
          </View>
        ) : (
          <View style={[auth.panel, { marginBottom: 8 }]}>
            <Rise key={step}>
              <Glass>
                <T n={24} b={800} c="white">
                  {headline}
                </T>
                {step === "offline" ? (
                  <>
                    <T c={light}>Check your connection and try again.</T>
                    <Btn title="Try again" loading={busy} on={init} />
                  </>
                ) : step === "code" ? (
                  <>
                    <T c={light}>
                      {demo
                        ? `Demo code for ${selected[1]} · ${test.code}`
                        : test.code && test.id === phone
                          ? `Test code for +91 ${phone} · ${test.code}`
                          : `Sent to +91 ${phone}`}
                    </T>
                    <Otp
                      value={code}
                      wrong={/^(Wrong|Enter|Invalid|Expired)/i.test(error)}
                      on={(v) => {
                        pin(v);
                        err("");
                        if (v.length === 6 && !busy) login(undefined, v);
                      }}
                    />
                    {busy || leaving ? (
                      <ActivityIndicator color={saffron} />
                    ) : (
                      code.length === 6 && (
                        <Btn title="Verify code" on={() => login()} />
                      )
                    )}
                    <Row
                      style={{
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                      }}
                    >
                      {link(demo ? "Change account" : "Change number", restart)}
                      {remaining > 0 ? (
                        <T c={light} n={13}>
                          Resend in {remaining}s
                        </T>
                      ) : (
                        link("Resend code", () =>
                          login(demo ? test.id : undefined, "", true),
                        )
                      )}
                    </Row>
                  </>
                ) : step === "name" ? (
                  <>
                    <T c={light}>Your rider will see this name at pickup.</T>
                    <Field
                      autoFocus
                      accessibilityLabel="Full name"
                      placeholder="Full name"
                      placeholderTextColor="#BFC3D5"
                      autoComplete="name"
                      autoCapitalize="words"
                      maxLength={80}
                      value={name}
                      onChangeText={(v) => {
                        rename(v);
                        err("");
                      }}
                      onSubmitEditing={() => login()}
                      style={[auth.field, { color: "white" }]}
                    />
                    <Btn
                      title="Create account"
                      loading={busy || leaving}
                      on={() => login()}
                      arrow
                    />
                    {link("Change number", restart)}
                  </>
                ) : demo ? (
                  <>
                    <View style={{ gap: 8 }}>
                      <T c={light} n={14}>
                        Demo account
                      </T>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Choose demo account"
                        accessibilityState={{ expanded: picker }}
                        onPress={() => expand((v) => !v)}
                        style={auth.field}
                      >
                        <Row style={s.spread}>
                          <T n={16} c="white" b={700} style={s.fill}>
                            {selected[1]} · {selected[2]}
                          </T>
                          <ChevronDown
                            size={18}
                            color="white"
                            style={{
                              transform: [
                                { rotate: picker ? "180deg" : "0deg" },
                              ],
                            }}
                          />
                        </Row>
                      </Pressable>
                      {picker && (
                        <Rise>
                          {accounts.map(([id, title, kind], i) => (
                            <Pressable
                              key={id}
                              accessibilityRole="radio"
                              accessibilityState={{ checked: account === i }}
                              onPress={() => {
                                choose(i);
                                expand(false);
                                err("");
                              }}
                            >
                              <Row
                                style={{ minHeight: 46, paddingHorizontal: 10 }}
                              >
                                <T n={15} b={700} c="white">
                                  {title}
                                </T>
                                <T n={14} c={light} style={s.fill}>
                                  {kind}
                                </T>
                                {account === i && (
                                  <Check size={18} color={saffron} />
                                )}
                              </Row>
                            </Pressable>
                          ))}
                        </Rise>
                      )}
                    </View>
                    {!picker && (
                      <Btn
                        title="Continue"
                        arrow
                        loading={busy}
                        on={() => login(selected[0])}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <View style={auth.field}>
                      <Row>
                        <T n={16} c="white" b={700}>
                          +91
                        </T>
                        <View
                          style={{
                            height: 20,
                            width: 1,
                            backgroundColor: "#FFFFFF50",
                          }}
                        />
                        <Field
                          accessibilityLabel="10-digit mobile number"
                          placeholder="Mobile number"
                          placeholderTextColor="#BFC3D5"
                          keyboardType="phone-pad"
                          autoComplete="tel"
                          textContentType="telephoneNumber"
                          returnKeyType="done"
                          value={phone}
                          onChangeText={(v) => {
                            err("");
                            number(
                              v
                                .replace(/\D/g, "")
                                .replace(/^(91|0)(?=\d{10}$)/, "")
                                .slice(0, 10),
                            );
                          }}
                          onSubmitEditing={() => login()}
                          style={{
                            flex: 1,
                            paddingHorizontal: 2,
                            borderWidth: 0,
                            backgroundColor: "transparent",
                            color: "white",
                          }}
                        />
                      </Row>
                    </View>
                    <Btn
                      title="Send code"
                      loading={busy}
                      on={() => login()}
                      arrow
                    />
                    <T
                      n={13}
                      c={light}
                      style={{ lineHeight: 19, textAlign: "center" }}
                    >
                      By continuing you agree to our{" "}
                      {(["terms", "privacy"] as const).map((page, i) => (
                        <React.Fragment key={page}>
                          {i > 0 && " and "}
                          <T
                            n={13}
                            b={700}
                            c="white"
                            style={{ textDecorationLine: "underline" }}
                            on={() =>
                              Linking.openURL(site + "/" + page).catch(() =>
                                err("Can’t open the page."),
                              )
                            }
                          >
                            {i ? "privacy policy" : "terms"}
                          </T>
                        </React.Fragment>
                      ))}
                      .
                    </T>
                  </>
                )}
                {!!error && step !== "offline" && (
                  <T c="#FFB5B6" b={700}>
                    {error}
                  </T>
                )}
              </Glass>
            </Rise>
          </View>
        )}
        <View style={{ flex: 0.36 }} />
      </ScrollView>
    </Avoid>
  );
}
export default function App() {
  // Opened by a ride request, the app shows only that
  const [launch, setLaunch] = useState(() => Date.now() - opened > 30000);
  const [first, show] = useState<Shown>();
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Guard>
        <Shell covered={launch} show={show} />
      </Guard>
      {launch && (
        <Launch
          ready={!!first}
          now={!!first?.request}
          done={() => setLaunch(false)}
        />
      )}
    </SafeAreaProvider>
  );
}
