import React, { ReactNode, useEffect, useRef, useState } from "react";
import {
  View,
  ScrollView,
  Pressable,
  AppState,
  BackHandler,
  Linking,
  Platform,
  Share,
  StyleSheet,
  ActivityIndicator,
  Keyboard,
} from "react-native";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Check,
  Banknote,
  Bell,
  ChevronDown,
  ChevronRight,
  History,
  LocateFixed,
  MapPinned,
  MessageCircle,
  Navigation,
  Phone,
  RefreshCw,
  Share2,
  ShieldCheck,
  Star,
  Ticket,
  Trash,
  UserRound,
  Wallet,
  X,
} from "./Icons";
import {
  Avoid,
  Btn,
  Drawer,
  Row,
  Field,
  Item,
  Otp,
  Popup,
  Round,
  T,
  s,
  Empty,
  Radio,
  StopDot,
  LoadingHome,
  LoadingRows,
  Shimmer,
} from "./UI";
import { Beat, Ends, Plate, Road, Services, Stub, Tiles } from "./Ticket";
import RoutePicker from "./RoutePicker";
import { Drain, Rise, away } from "./Motion";
import {
  Vehicle,
  Mark,
  mapColors,
  saffron,
  orange,
  primary,
  green,
  ink,
  muted,
  red,
  border,
  surface,
  edge,
  accent,
} from "./Art";
import {
  Board,
  Point,
  Ride,
  Quote,
  Kind,
  Client,
  Rating,
  places,
  brief,
  date,
  day,
  clock,
  km,
  mins,
  active,
  nameOf,
  upiLink,
  OFFLINE,
  SLOW,
} from "./data";
import Map from "./Map";
import { offsetKm } from "./camera";
import { ring } from "./AlertTone";
import { Need, Payment, Unit, Fare } from "./data";
import Qr from "./Qr";
function paymentStatus(p: Payment) {
  const labels: Record<string, string> = {
    pending: p.ride
      ? "Awaiting payment"
      : p.claimed
        ? "Being checked"
        : "Not finished",
    unpaid: "Not received",
    failed: p.sub ? "Payment failed" : "Payment not found",
    waived: "Fare waived",
  };
  return p.paid ? "Paid" : labels[p.state] || p.state;
}
function billing(f: Fare) {
  return f.unit === "km" || !f.unit
    ? "Distance"
    : f.units + " " + f.unit + (f.units === 1 ? "" : "s");
}
import Avatar from "./Avatar";
/** A spinner that says so when it takes long */
function Wait() {
  const [slow, set] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => set(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Row>
      <ActivityIndicator color={orange} />
      {slow && <T b={700}>Slow connection. Please wait.</T>}
    </Row>
  );
}
const apart = (p: Point, q: Point) => {
  const { x, y } = offsetKm(p, q);
  return Math.hypot(x, y);
};
function Stars({ of }: { of?: Rating }) {
  if (!of) return null;
  return (
    <Row g={4}>
      <Star size={13} color={saffron} />
      <T n={12} b={700}>
        {of.count
          ? `${of.stars.toFixed(1)} · ${of.count} ${of.count === 1 ? "rating" : "ratings"}`
          : "New, no ratings yet"}
      </T>
    </Row>
  );
}
type Page =
  | "home"
  | "trips"
  | "account"
  | "pass"
  | "pricing"
  | "route"
  | "receipt"
  | "report"
  | "finish"
  | "cancel"
  | "mode"
  | "money"
  | "inbox"
  | "name"
  | "apply"
  | "upi"
  | "alerts"
  | "receiver"
  | "logout"
  | "delete"
  | "sure";
/** These open over the screen the person is on. Everything else fills the screen. */
const popups: Page[] = [
  "pricing",
  "report",
  "finish",
  "cancel",
  "mode",
  "name",
  "upi",
  "alerts",
  "receiver",
  "logout",
  "delete",
  "sure",
];
const styles = StyleSheet.create({
  again: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 64,
  },
  trip: {
    borderRadius: 0,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: border,
  },
  news: {
    position: "absolute",
    top: 10,
    right: 11,
    borderWidth: 1.5,
    borderColor: "white",
    width: 11,
    height: 11,
    backgroundColor: primary,
  },
  done: { width: 68, height: 68, borderRadius: 34, backgroundColor: green },
  strip: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 15,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: edge,
    backgroundColor: surface,
  },
  between: {
    flex: 1,
    minWidth: 12,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: "#A9B4C0",
  },
  // Frosted glass: see-through white, light on its upper rim, shadow below
  where: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 66,
    paddingLeft: 20,
    paddingRight: 8,
    borderRadius: 33,
    borderWidth: 1.5,
    borderColor: edge,
    backgroundColor: "#E3E8EECC",
    boxShadow: "inset 0 2px 1px #FFFFFF, 0 8px 20px #17213126",
  },
  go: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: primary,
  },
});

export default function Mobile({
  client,
  top = 0,
  bottom = 0,
}: {
  client: Client;
  top?: number;
  bottom?: number;
}) {
  const { demo, preview } = client;
  const [overview, setOverview] = useState(false);
  const [compact, setCompact] = useState(false);
  const [b, set] = useState<Board>(),
    [error, err] = useState(""),
    [busy, wait] = useState(false),
    [rider, mode] = useState(!!client.initialRider),
    [page, go] = useState<Page>("home"),
    [leaving, leave] = useState(false);
  const [pick, origin] = useState<Point | undefined>(
      demo ? places[0] : undefined,
    ),
    [drop, end] = useState<Point | undefined>(demo ? places[1] : undefined),
    [via, stopAt] = useState<Point[]>([]),
    [quoting, price] = useState(false),
    [quote, setQuote] = useState<Quote>(),
    [kind, select] = useState<Kind>("Bike"),
    [parcel, send] = useState(false),
    [receiver, reach] = useState("");
  const [unit, setUnit] = useState<Unit>("km"),
    [units, setUnits] = useState(1);
  function pricing() {
    setUnit(quote?.options[0]?.unit || "km");
    setUnits(quote?.options[0]?.units || 1);
    open("pricing");
  }
  const [focus, choose] = useState(1),
    [text, input] = useState(""),
    [selected, show] = useState(""),
    [reset, center] = useState(0);
  const [papers, fill] = useState({
    vehicle: "Bike" as Kind,
    plate: "",
    licence: "",
    upi: "",
  });
  const [expandedPayment, expandPayment] = useState("");
  const [dismissed, dismiss] = useState("");
  const [near, nearby] = useState<{
      unserved?: boolean;
      count: number;
      nearby: Board["nearby"];
    }>(),
    [tick, time] = useState(0);
  const riding = useRef(false),
    retryAt = useRef(0);
  const startup = useRef(false),
    last = useRef(""),
    seq = useRef(0),
    applied = useRef(0),
    working = useRef(false);
  const stack = useRef<Page[]>([]);
  const popup = popups.includes(page);
  const under = popup
    ? stack.current.findLast((p) => !popups.includes(p)) || "home"
    : page;
  const [question, setQuestion] = useState({
    title: "",
    body: "",
    yes: "",
    op: "",
    id: "",
    more: {},
  });
  function shut() {
    if (!working.current && !leaving) back();
  }
  /** For steps that one wrong tap must not take */
  function sure(q: Omit<typeof question, "more"> & { more?: object }) {
    setQuestion({ more: {}, ...q });
    open("sure");
  }
  function navigate(p: Page) {
    Keyboard.dismiss();
    err("");
    input("");
    go(p);
  }
  function open(p: Page) {
    if (p === page) return;
    if (p === "home") stack.current = [];
    else stack.current.push(page);
    navigate(p);
  }
  function back() {
    if (working.current && page === "logout") return;
    navigate(stack.current.pop() || "home");
  }
  const hour = useRef(0);
  const lost = useRef("");
  const [net, link] = useState<"" | "slow" | "off">("");
  const waiting = useRef(0);
  const version = useRef<number | undefined>(undefined);
  const updated = useRef(false);
  /** A tap also brings back the new screen, so it takes one trip to the server and not two */
  const ask: Client["ask"] = async (v) => {
    if (!working.current || v.op === "snapshot") return client.ask(v);
    const n = ++seq.current;
    const { fresh, ...reply } = await client.ask({ ...v, fresh: true });
    if (fresh) {
      updated.current = true;
      await land(n, fresh);
    }
    return reply;
  };
  async function land(
    n: number,
    data: Board & { version?: number; unchanged?: boolean },
  ) {
    // Slow replies overlap; dropping all but the newest would never show any
    if (n <= applied.current) return;
    applied.current = n;
    const old = lost.current;
    lost.current = "";
    link("");
    if (old) err((m) => (m === old ? "" : m));
    time(data.now);
    if (data.unchanged) return;
    version.current = data.version;
    hour.current = Math.floor((data.now + 19800) / 3600);
    const ride = data.rides.find(active);
    if (!data.me.approved && !ride) mode(false);
    if (ride) {
      // A search moves in and out of "offered" while the customer may be typing
      const token =
        ride.id + (ride.status === "searching" ? "offered" : ride.status);
      if (token !== last.current) {
        last.current = token;
        mode(ride.rider === data.me.id);
        stack.current = [];
        setOverview(false);
        go("home");
        input("");
        err("");
        setQuote(undefined);
        stopAt([]);
        end(undefined);
      }
    } else if (last.current) {
      const finished = data.rides.find((r) => last.current.startsWith(r.id));
      if (finished) {
        show(finished.id);
        stack.current = [];
        go("receipt");
        input("");
        err("");
      }
      last.current = "";
    }
    const first = !startup.current;
    if (first) {
      startup.current = true;
      if (!ride && data.me.approved) {
        mode(true);
        if (data.me.until <= data.now) go("pass");
      }
      if (!data.me.approved && !ride) mode(false);
      if (
        !ride &&
        !data.me.approved &&
        !client.initialRider &&
        !data.me.online &&
        preview
      )
        await calculate(places.slice(0, 2)).catch((e) => err(e.message));
    }
    riding.current = !!ride || data.me.online;
    set(data);
    if (first)
      client.ready?.(ride?.status === "offered" && ride.rider === data.me.id);
  }
  async function sync(wait = 0) {
    const n = ++seq.current;
    waiting.current++;
    const late = setTimeout(() => link((v) => v || "slow"), (wait + 5) * 1000);
    try {
      const data: Board & { version?: number; unchanged?: boolean } = await ask(
        { op: "snapshot", version: version.current, hour: hour.current, wait },
      );
      await land(n, data);
    } catch (e: any) {
      if (e.message === "Sign in again" && client.logout) client.logout();
      else {
        retryAt.current = Date.now() + 3000;
        if (!startup.current) client.ready?.(false);
        lost.current = e.message;
        // The strip at the bottom says it, without covering the last update
        if (e.message === OFFLINE || e.message === SLOW)
          link(e.message === OFFLINE ? "off" : "slow");
        else err(e.message);
      }
    } finally {
      clearTimeout(late);
      waiting.current--;
    }
  }
  async function run(f: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    updated.current = false;
    wait(true);
    err("");
    try {
      await f();
      if (!updated.current) await sync();
    } catch (e: any) {
      // The server may have done it and only the reply was lost
      err(e.message || "Please try again");
    } finally {
      wait(false);
      working.current = false;
    }
  }
  useEffect(() => {
    sync();
    const h = setInterval(
      () => {
        if (
          working.current ||
          waiting.current ||
          Date.now() < retryAt.current ||
          AppState.currentState === "background"
        )
          return;
        // The server answers as soon as something changes. On a trip a lost line shows sooner
        sync(preview ? 0 : riding.current ? 10 : 25);
      },
      preview ? 850 : 500,
    );
    return () => {
      clearInterval(h);
      applied.current = ++seq.current;
    };
  }, [client]);
  const me = b?.me,
    trip = b?.rides.find(active),
    isDriver = trip?.rider === me?.id;
  const soundKey =
    isDriver && trip?.status === "offered" && trip.expires > tick && !busy
      ? trip.id
      : "";
  useEffect(() => {
    if (!soundKey || !trip) return;
    let stop: (() => void) | undefined;
    let active = true;
    try {
      stop = ring();
    } catch {}
    function silence() {
      if (active) {
        active = false;
        stop?.();
      }
    }
    const dead = setTimeout(silence, Math.max(0, trip.expires - tick) * 1000);
    return () => {
      clearTimeout(dead);
      silence();
    };
  }, [soundKey]);
  async function gps(use: boolean, keep = false) {
    if (!client.locate) return;
    const pos = await client.locate();
    if (use) {
      if (pos.rough)
        err("Your phone shares only a rough location. Check the pickup.");
      origin((p) => (keep && p) || pos);
      if (!keep) setQuote(undefined);
      // The rider needs an address, not the words "Current location"
      nameOf(client, pos).then((label) => {
        if (label !== "Pinned location")
          origin((p) => (p === pos ? { ...pos, label } : p));
      });
      center((n) => n + 1);
    }
    if (!use || me?.online || isDriver) await ask({ op: "locate", pos });
  }
  useEffect(() => {
    if (!me || demo) return;
    let h: ReturnType<typeof setInterval> | undefined;
    if (!startupGps.current) {
      startupGps.current = true;
      gps(true, true).catch(() =>
        err("Allow location or select your pickup manually."),
      );
    }
    let stop: (() => void) | undefined,
      ended = false,
      healthy = false;
    if ((me.online || (trip && isDriver)) && client.watch) {
      const denied = "Location unavailable. Check permissions.";
      const fail = () => {
        healthy = false;
        if (!ended) err(denied);
      };
      // A lost request is not a GPS problem; the next tick sends a fresh position
      const retry = () => {
        healthy = false;
      };
      const send = (pos: Point) => {
        if (ended) return;
        err((m) => (m === denied ? "" : m));
        healthy = true;
        ask({ op: "locate", pos }).catch(retry);
      };
      const refresh = () => client.locate!().then(send, fail);
      const start = () =>
        client.watch!(send, fail)
          .then((f) => {
            if (ended) f();
            else stop = f;
          })
          .catch(fail);
      start();
      h = setInterval(() => {
        // Android refuses to follow the rider when the app is left while it opens
        if (!stop && AppState.currentState === "active") start();
        if (healthy)
          ask({ op: "heartbeat" })
            .then((v) => v.stale && refresh())
            .catch(retry);
        else refresh();
      }, 20000);
    }
    return () => {
      ended = true;
      stop?.();
      clearInterval(h);
    };
  }, [!!me, me?.online, trip?.id, isDriver, client]);
  useEffect(() => {
    if (!trip && !quote && !rider) return;
    const h = setInterval(() => time((n) => n + 1), 1000);
    return () => clearInterval(h);
  }, [!!trip, !!quote, rider]);
  const startupGps = useRef(false);
  const told = useRef(false);
  const [needed, setNeeded] = useState<Need[]>();
  // Coming back from the phone's settings must show the new state
  useEffect(() => {
    if (page !== "alerts" || !client.needs) return;
    const look = () => client.needs!().then(setNeeded, () => {});
    look();
    const h = AppState.addEventListener("change", (v) => {
      if (v === "active") look();
    });
    return () => h.remove();
  }, [page, client]);
  // Asks about a payment the rider may just have finished in their UPI app
  const check = useRef(() => {});
  useEffect(() => {
    if (page !== "pass") return;
    const h = setInterval(() => check.current(), 10000);
    return () => clearInterval(h);
  }, [page]);
  useEffect(() => {
    const home = page === "home";
    if (Platform.OS !== "android" || (home && !quote)) return;
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      if (home) clear();
      else shut();
      return true;
    });
    return () => h.remove();
  }, [page, leaving, !!quote]);
  useEffect(() => {
    const h = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        check.current();
        sync();
        if (!rider && !trip && pick) refreshNear(pick);
        // Location may just have been allowed in the settings
        if (!rider && !trip && !pick && !demo) gps(true, true).catch(() => {});
      }
    });
    return () => h.remove();
  }, [rider, trip?.id, pick, client]);
  useEffect(() => {
    if (["inbox", "money", "pass", "account", "receipt", "mode"].includes(page))
      sync();
  }, [page]);

  const searching =
    !isDriver && (trip?.status === "searching" || trip?.status === "offered");
  const approaching = trip?.status === "accepted" || trip?.status === "arrived";
  const mapStage = searching
    ? "search"
    : approaching
      ? "pickup"
      : trip?.status === "started"
        ? "trip"
        : trip || quote
          ? "route"
          : "location";
  const plan = [pick, ...via, drop];
  const focusPoint = searching ? trip?.from : pick;
  const nearRequest = useRef(0);
  function refreshNear(p: Point) {
    const id = ++nearRequest.current;
    ask({ op: "nearby", pos: p })
      .then((v) => {
        if (id === nearRequest.current) nearby(v);
      })
      .catch(() => {
        if (id === nearRequest.current) nearby(undefined);
      });
  }
  useEffect(() => {
    if (!focusPoint || rider || (trip && !searching)) {
      nearby(undefined);
      return;
    }
    if (!searching || trip?.status !== "offered" || !near)
      refreshNear(focusPoint);
    const timer = setInterval(() => {
      if (AppState.currentState !== "background") refreshNear(focusPoint);
    }, 20000);
    return () => {
      clearInterval(timer);
      nearRequest.current++;
    };
  }, [
    focusPoint?.lat,
    focusPoint?.lng,
    rider,
    !!trip,
    searching,
    trip?.radius,
  ]);
  async function calculate(
    points: (Point | undefined)[] = plan,
    basis: Unit = quote?.options[0]?.unit || "km",
    count = quote?.options[0]?.units || 1,
    as = parcel,
  ) {
    const from = points[0],
      to = points[points.length - 1],
      via = points.slice(1, -1);
    if (!from || !to) throw Error("Choose pickup and destination");
    price(true);
    try {
      const v: Quote = await ask({
        op: "quote",
        from,
        via,
        to,
        unit: basis,
        units: count,
        parcel: as,
      });
      if (!v.options.length) throw Error("No rides available for this route.");
      setQuote(v);
      select(
        v.options.some((f) => f.vehicle === kind) ? kind : v.options[0].vehicle,
      );
    } finally {
      price(false);
    }
  }
  /** From the prices back to "Where to?" */
  function clear() {
    if (working.current) return;
    setQuote(undefined);
    stopAt([]);
    end(undefined);
  }
  function travel(points: Point[]) {
    origin(points[0]);
    stopAt(points.slice(1, -1));
    end(points[points.length - 1]);
  }
  async function book() {
    try {
      await ask({
        op: "book",
        id: quote!.id,
        vehicle: kind,
        ...(parcel && receiver && { receiver }),
      });
      reach("");
    } catch (e: any) {
      if (e.message !== "Refresh your fare before booking") throw e;
      // The server dropped this quote: a restart, a zone change or a newer quote elsewhere
      await calculate();
      throw Error("Your fare was refreshed. Check it and book again.");
    }
  }
  if (!b || !me)
    return error || net === "off" ? (
      <View style={[s.wrap, s.center, { gap: 18, padding: 26 }]}>
        <Mark size={49} />
        <T n={22} b={800}>
          {error ? "Something went wrong" : "No internet"}
        </T>
        <T c={muted} style={{ textAlign: "center" }}>
          {error || "Check your connection. We keep trying by ourselves."}
        </T>
        <Btn title="Try again" on={sync} />
        {client.logout && <Btn title="Sign out" soft on={client.logout} />}
      </View>
    ) : (
      <LoadingHome top={top} />
    );
  const receipt = b.rides.find((r) => r.id === selected);
  const recent = b.rides
    .filter((r) => r.customer === me.id)
    .flatMap((r) => [r.to, ...r.via, r.from])
    .filter(
      (p, i, all) =>
        p.lat &&
        p.label !== "Current location" &&
        all.findIndex((x) => x.label === p.label) === i,
    )
    .slice(0, 6);
  const fare = quote?.options.find((f) => f.vehicle === kind);
  const paid = me.until > tick;
  const today = b.rides.filter(
    (r) =>
      r.status === "completed" &&
      r.rider === me.id &&
      b.payments.some((p) => p.ride === r.id && p.paid) &&
      date(r.updated) === date(b.now),
  );
  const earnings = today.reduce((n, r) => n + r.fare.amount, 0);
  const due = b.payments.find(
    (p) =>
      p.ride &&
      (rider
        ? p.user === me.id && p.state === "pending"
        : p.payer === me.id && ["pending", "unpaid"].includes(p.state)),
  );
  function showDue() {
    show(due!.ride);
    open("receipt");
  }
  const earned = (days: number) =>
    b.payments
      .filter(
        (p) =>
          p.ride &&
          p.user === me.id &&
          p.paid &&
          b.now - p.paid_at < days * 86400,
      )
      .reduce((n, p) => n + p.amount, 0);
  function act(
    op: string,
    data: Record<string, unknown> = {},
    after?: () => void,
  ) {
    run(async () => {
      const v = await ask({ op, id: trip?.id, ...data });
      if (v.warning) err(v.warning);
      else after?.();
    });
  }
  function route(f = via.length + 1) {
    choose(f);
    open("route");
  }
  function locate() {
    run(async () => {
      if (demo) {
        origin(places[0]);
        setQuote(undefined);
      } else await gps(true);
    });
  }
  async function register() {
    await ask({ op: "push", token: await client.enable!() });
  }
  function online() {
    run(async () => {
      const list = me!.online || !client.needs ? [] : await client.needs();
      const missing = list.some((n) => !n.ok);
      // Once per start of the app, and always for the location itself
      if (missing && (page !== "alerts" || !list[0].ok)) {
        setNeeded(list);
        if (!list[0].ok || !told.current) {
          told.current = true;
          open("alerts");
          return;
        }
      }
      const pos = me!.online ? null : demo ? me!.pos : await client.locate!();
      await ask({ op: "online", online: !me!.online, pos });
    });
  }
  function switchTo(value: boolean) {
    if (value === rider) return back();
    run(async () => {
      if (me!.online) await ask({ op: "online", online: false });
      mode(value);
      open("home");
    });
  }
  function phone(num?: string, how = "tel:") {
    if (demo) err("Calls and messages are off in the demo.");
    else if (num)
      Linking.openURL(how + num).catch(() => err("Phone unavailable"));
  }
  function apply() {
    fill({
      vehicle: me!.vehicle || b!.settings.vehicles[0],
      plate: me!.plate,
      licence: me!.licence,
      upi: me!.upi,
    });
    open("apply");
  }
  function upi() {
    open("upi");
    input(me!.upi);
  }
  const join = !me.approved && (
    <Item
      icon={Navigation}
      title="Become a rider"
      sub={me.applied ? "Application sent" : "Apply with your vehicle details"}
      on={apply}
    />
  );
  function maps(p: Point, via: Point[] = []) {
    const at = (x: Point) => `${x.lat},${x.lng}`;
    const stops = via.length ? "&waypoints=" + via.map(at).join("%7C") : "";
    Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${at(p)}${stops}`,
    ).catch(() => err("Unable to open Maps"));
  }
  const helpful = b.settings.help || client.support;
  function help() {
    const { help } = b!.settings;
    const text = trip ? `Rydkro ride #${trip.id.slice(0, 6)}: ` : "Rydkro: ";
    Linking.openURL(
      help
        ? `https://wa.me/91${help}?text=${encodeURIComponent(text)}`
        : "mailto:" + client.support,
    ).catch(() => err("Write to " + (help || client.support)));
  }
  function report(r: Ride) {
    show(r.id);
    open("report");
  }
  function rows(points: Point[]) {
    return (
      <View style={{ gap: 11 }}>
        <View
          style={{
            position: "absolute",
            left: 6,
            width: 2,
            top: 12,
            bottom: 12,
            backgroundColor: "#A9B4C0",
          }}
        />
        {points.map((p, i) => {
          const name = brief(p.label),
            rest = p.label.slice(name.length).replace(/^,\s*/, "");
          return (
            <Row key={i} g={13} style={{ alignItems: "flex-start" }}>
              <View style={{ paddingTop: 4 }}>
                <StopDot pickup={!i} between={i > 0 && i < points.length - 1} />
              </View>
              <View style={s.fill}>
                <T n={15} lines={2} b={800}>
                  {name}
                </T>
                {!!rest && (
                  <T n={13} c={muted} lines={2}>
                    {rest}
                  </T>
                )}
              </View>
            </Row>
          );
        })}
      </View>
    );
  }
  function share(r: Ride) {
    run(async () => {
      let msg = `Follow this Rydkro ${r.parcel ? "parcel" : "ride"} from ${r.from.label} to ${r.to.label} with ${r.driver?.name}, ${r.driver?.plate}.`;
      if (client.site) {
        const { token } = await ask({ op: "share", id: r.id });
        msg += ` ${client.site}/trip/${token}`;
      }
      if (Platform.OS === "web") {
        navigator.clipboard
          ?.writeText(msg)
          .then(() => err("Trip details copied."))
          .catch(() => err(msg)) ?? err(msg);
      } else Share.share({ message: msg });
    });
  }
  /** What is going on, and one line about it */
  function status(r: Ride): [string, string] {
    const what = r.parcel ? "parcel" : "ride";
    const left = Math.max(0, r.expires - tick) + " s left";
    const away =
      r.away &&
      `${r.away.km} km ${isDriver ? "to pickup" : "away"} · about ${r.away.min} min`;
    switch (r.status) {
      case "confirming":
        return isDriver
          ? ["Awaiting reply", `They are checking the fare · ${left}`]
          : ["Confirm your fare", `It stays the same · ${left}`];
      case "accepted":
        return isDriver
          ? ["Head to pickup", away || ""]
          : ["Rider on the way", away || "Waiting for their location"];
      case "arrived":
        return isDriver
          ? ["Ask for the PIN", `It is on the customer’s phone.`]
          : [
              "Your rider is here",
              r.parcel
                ? "Give them the parcel and the PIN."
                : "Tell them the PIN to start.",
            ];
      case "started":
        return [
          r.parcel ? "Parcel on the way" : "On the way",
          r.fare.unit === "km" || !r.fare.unit
            ? "Arriving about " + clock(r.updated + r.fare.route.seconds)
            : billing(r.fare) + " · Fixed fare",
        ];
      default:
        return isDriver
          ? [
              `New ${what} request`,
              `${Math.max(0.1, apart(me!.pos, r.from)).toFixed(1)} km away · ${left}`,
            ]
          : [
              "Finding your rider",
              "Within " +
                (r.radius < 1 ? r.radius * 1000 + " m" : r.radius + " km") +
                (r.invited
                  ? ` · ${r.invited} ${r.invited === 1 ? "rider" : "riders"} asked`
                  : ""),
            ];
    }
  }
  function onTrip(r: Ride) {
    const offer = ["searching", "offered"].includes(r.status),
      confirming = r.status === "confirming",
      started = r.status === "started",
      met = !offer && !confirming;
    const [title, sub] = status(r);
    const whole = apart(r.from, r.to);
    // shortcut: straight distances, so on a trip with stops the vehicle on the line can wait or step back
    const progress =
      offer && !isDriver
        ? undefined
        : !started
          ? 0
          : r.position && whole > 0.3
            ? Math.min(1, Math.max(0.05, 1 - apart(r.position, r.to) / whole))
            : 0.5;
    const other = isDriver ? r.passenger : r.driver?.name || "Rider";
    return (
      <View style={[s.section, { gap: 16 }]}>
        <Row style={{ alignItems: "flex-start" }} g={14}>
          <View style={[s.fill, { gap: 3 }]}>
            <T n={compact ? 20 : 25} b={800}>
              {title}
            </T>
            {!!sub && <T c={muted}>{sub}</T>}
          </View>
          <View style={{ alignItems: "flex-end", gap: 3 }}>
            <T n={compact ? 20 : 25} b={800}>
              ₹{r.fare.amount}
            </T>
            <T n={13} c={muted}>
              {km(r.fare)} · {mins(r.fare)}
            </T>
          </View>
        </Row>
        {isDriver && r.status === "arrived" && (
          <Otp
            light
            n={4}
            label="Passenger PIN"
            value={text}
            on={(v) => {
              input(v);
              err("");
            }}
            wrong={/PIN/.test(error)}
          />
        )}
        {(isDriver || !offer) && (
          <Row g={compact ? 8 : 12}>
            <Avatar name={other} size={compact ? 36 : 46} />
            <View style={[s.fill, { gap: 4 }]}>
              <Row g={6}>
                <T n={17} b={800} lines={1} style={{ flexShrink: 1 }}>
                  {other}
                </T>
                {!isDriver && met && !compact && !!r.driver?.rating.count && (
                  <>
                    <Star size={13} color={saffron} />
                    <T n={13} b={700}>
                      {r.driver.rating.stars.toFixed(1)}
                    </T>
                  </>
                )}
              </Row>
              {!isDriver && met && r.driver ? (
                <Plate text={r.driver.plate} />
              ) : (
                <Stars of={isDriver ? r.passengerRating : r.driver?.rating} />
              )}
            </View>
            {met &&
              (
                [
                  ["Message", MessageCircle, "sms:"],
                  ["Call", Phone, "tel:"],
                ] as const
              ).map(([label, icon, how]) => (
                <Round
                  key={label}
                  label={label}
                  icon={icon}
                  on={() =>
                    phone(isDriver ? r.passengerPhone : r.driverPhone, how)
                  }
                />
              ))}
          </Row>
        )}
        <Stub
          parts={[
            !isDriver &&
              !!r.pin && {
                solid: true,
                body: (
                  <Row>
                    <View style={s.fill}>
                      <T n={16} b={800} c="white">
                        Trip PIN
                      </T>
                      <T n={13} c="white">
                        Share only at pickup
                      </T>
                    </View>
                    <View testID="pin">
                      <T b={800} n={30} c="white" style={{ letterSpacing: 6 }}>
                        {r.pin}
                      </T>
                    </View>
                  </Row>
                ),
              },
            {
              body: (
                <View style={{ gap: 10 }}>
                  <Road
                    kind={r.fare.vehicle}
                    parcel={r.parcel}
                    stops={r.via.length}
                    progress={progress}
                  />
                  {r.via.length ? (
                    rows([r.from, ...r.via, r.to])
                  ) : (
                    <Ends from={r.from.label} to={r.to.label} />
                  )}
                </View>
              ),
            },
            !!r.receiver && {
              body: (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => phone(r.receiver)}
                >
                  <Row>
                    <Phone size={17} color={ink} />
                    <T b={700} style={s.fill}>
                      {isDriver ? "Call the receiver" : "Receiver"}
                    </T>
                    <T b={800}>+91 {r.receiver}</T>
                  </Row>
                </Pressable>
              ),
            },
          ]}
        />
      </View>
    );
  }
  /** The buttons of a trip stay in sight below what scrolls */
  function tripFoot(r: Ride) {
    const started = r.status === "started",
      arrived = r.status === "arrived";
    const pair = (left: ReactNode, right: ReactNode) => (
      <Row>
        <View style={{ flex: 0.8 }}>{left}</View>
        <View style={{ flex: 1.2 }}>{right}</View>
      </Row>
    );
    const what = r.parcel ? "parcel" : "ride";
    const quit = (
      <Pressable
        accessibilityRole="button"
        onPress={() => open("cancel")}
        style={[s.center, { minHeight: 44 }]}
      >
        <T b={800} c={red}>
          Cancel {what}
        </T>
      </Pressable>
    );
    const over = tick >= r.expires;
    if (["searching", "offered"].includes(r.status))
      return isDriver
        ? pair(
            <Btn
              title="Reject"
              soft
              danger
              disabled={over}
              on={() => act("reject")}
            />,
            <Btn
              title={"Accept " + what}
              disabled={over}
              on={() => act("accept")}
            />,
          )
        : quit;
    if (r.status === "confirming")
      return isDriver
        ? quit
        : pair(
            <Btn
              title="Cancel"
              soft
              danger
              on={() => act("cancel", { reason: "Declined final fare" })}
            />,
            <Btn
              title={"Confirm ₹" + r.fare.amount}
              disabled={over}
              on={() => act("confirm", { amount: r.fare.amount })}
            />,
          );
    if (!isDriver) return started ? null : quit;
    if (arrived)
      return (
        <>
          <Btn
            title={r.parcel ? "Parcel collected" : "Start ride"}
            arrow
            on={() =>
              text.length !== 4
                ? err("Ask your customer for the 4-digit PIN")
                : act("start", { pin: text })
            }
          />
          {quit}
        </>
      );
    return (
      <>
        {pair(
          <Btn
            soft
            title="Directions"
            on={() => (started ? maps(r.to, r.via) : maps(r.from))}
          />,
          <Btn
            title={
              !started
                ? "I’ve arrived"
                : r.parcel
                  ? "Delivered"
                  : "Complete ride"
            }
            on={() =>
              !started ? act("arrive") : demo ? act("finish") : open("finish")
            }
          />,
        )}
        {!started && quit}
      </>
    );
  }
  function homeRider() {
    const days = Math.max(0, Math.ceil((me!.until - tick) / 86400));
    const facts = [
      ["₹" + earnings, "Today", "money"],
      ["" + today.length, today.length === 1 ? "Trip" : "Trips", "trips"],
      ["" + days, days === 1 ? "Day of pass" : "Days of pass", "pass"],
    ] as const;
    return (
      <View style={s.section}>
        <Row g={me!.online ? 6 : 14}>
          {me!.online && <Beat />}
          <View style={[s.fill, { gap: 2 }]}>
            <T n={26} b={800}>
              {me!.online ? "You're online" : "You're offline"}
            </T>
            <T c={muted}>
              {me!.online
                ? "Requests nearby ring here"
                : paid
                  ? "Go online to get requests"
                  : needPass}
            </T>
          </View>
        </Row>
        {due && (
          <Item
            icon={Wallet}
            title={`Did you get ₹${due.amount}?`}
            sub="Answer before your next ride."
            on={showDue}
          />
        )}
        <Row
          g={0}
          style={{
            backgroundColor: surface,
            borderRadius: 26,
            borderWidth: 1.5,
            borderColor: edge,
          }}
        >
          {facts.map(([n, l, to], i) => (
            <Pressable
              key={to}
              accessibilityRole="button"
              accessibilityLabel={`${n} ${l}`}
              onPress={() => open(to)}
              style={({ pressed }) => [
                s.fill,
                {
                  paddingVertical: 16,
                  borderRadius: 0,
                  opacity: pressed ? 0.6 : 1,
                },
                i > 0 && { borderLeftWidth: 1.5, borderLeftColor: edge },
              ]}
            >
              <T
                n={24}
                b={800}
                c={to === "pass" && !paid ? red : ink}
                lines={1}
                style={{ textAlign: "center" }}
              >
                {n}
              </T>
              <T n={12} c={muted} lines={1} style={{ textAlign: "center" }}>
                {l}
              </T>
            </Pressable>
          ))}
        </Row>
      </View>
    );
  }
  /** Before a route is chosen: "Where to?" and the places they went to */
  const starting =
    !trip && !rider && !quote && !quoting && !due && b.settings.bookings;
  const elsewhere = recent.filter((p) => p.label !== pick?.label);
  const again = elsewhere.map((p) => {
    const name = brief(p.label);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={p.label}
        style={({ pressed }) => [styles.again, pressed && { opacity: 0.55 }]}
        onPress={() =>
          run(async () => {
            await calculate([pick, ...via, p]);
            end(p);
          })
        }
      >
        <View style={s.icon}>
          <History size={19} color={ink} />
        </View>
        <View style={s.fill}>
          <T b={700} n={16} lines={1}>
            {name}
          </T>
          {p.label.length > name.length && (
            <T n={13} c={muted} lines={1}>
              {p.label.slice(name.length).replace(/^,\s*/, "")}
            </T>
          )}
        </View>
      </Pressable>
    );
  });
  const readyToBook =
    !trip && !rider && !due && !quoting && b.settings.bookings && quote && fare;
  function homeCustomer() {
    if (due)
      return (
        <View style={s.section}>
          <T n={25} b={800}>
            ₹{due.amount} payment due
          </T>
          <T c={muted}>
            Pay your rider in cash or by UPI. You can book again once they
            confirm it. If they don’t, report a problem in the ride.
          </T>
          <Btn title="View ride" arrow on={showDue} />
        </View>
      );
    if (!b!.settings.bookings)
      return (
        <View style={s.section}>
          <T n={25} b={800}>
            Bookings are paused
          </T>
          <Btn title="Refresh" soft on={sync} />
        </View>
      );
    const chosen = fare && quote && !quoting;
    return (
      <View
        style={[
          s.section,
          { gap: compact ? 9 : 13 },
          compact && { paddingTop: 12 },
        ]}
      >
        {quoting ? (
          <>
            <Shimmer h={compact ? 40 : 46} r={23} />
            <Row>
              {[0, 1, 2].map((i) => (
                <View key={i} style={s.fill}>
                  <Shimmer h={compact ? 122 : 168} r={24} />
                </View>
              ))}
            </Row>
            <Shimmer h={38} w="62%" r={12} />
          </>
        ) : chosen ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit route"
              onPress={() => route()}
              style={({ pressed }) => [
                styles.strip,
                { minHeight: compact ? 40 : 46, opacity: pressed ? 0.6 : 1 },
              ]}
            >
              <StopDot pickup />
              <T b={700} lines={1} style={{ flexShrink: 1 }}>
                {brief(quote.from.label)}
              </T>
              {quote.via.length ? (
                <T n={12} b={700} c={muted} style={{ flexShrink: 0 }}>
                  {quote.via.length} stop{quote.via.length > 1 && "s"}
                </T>
              ) : (
                <View style={styles.between} />
              )}
              <StopDot pickup={false} />
              <T b={700} lines={1} style={{ flexShrink: 1 }}>
                {brief(quote.to.label)}
              </T>
              <T n={13} b={800} c={primary}>
                Edit
              </T>
            </Pressable>
            <Tiles
              options={quote.options}
              kind={kind}
              on={select}
              parcel={parcel}
              low={compact}
            />
            <Row style={s.spread}>
              <View style={s.fill}>
                <T b={800}>
                  {km(fare)} · {mins(fare)}
                </T>
                <T n={13} c={muted}>
                  Cash or UPI
                </T>
              </View>
              <Pressable
                accessibilityLabel={
                  parcel ? "Receiver’s phone" : "Change fare type"
                }
                accessibilityRole="button"
                onPress={() => {
                  if (!parcel) return pricing();
                  open("receiver");
                  input(receiver);
                }}
                style={({ pressed }) => [
                  s.pill,
                  { opacity: pressed ? 0.6 : 1 },
                ]}
              >
                <Row g={6}>
                  {parcel && <Phone size={15} color={ink} />}
                  <T n={13} b={700}>
                    {parcel ? receiver || "Receiver’s phone" : billing(fare)}
                  </T>
                  {!parcel && <ChevronDown size={14} color={ink} />}
                </Row>
              </Pressable>
            </Row>
          </>
        ) : (
          <>
            <Services parcel={parcel} on={send} low={compact} />
            <Pressable
              accessibilityRole="button"
              onPress={() => route(pick ? undefined : 0)}
              style={({ pressed }) => [
                styles.where,
                pressed && { transform: [{ scale: 0.98 }] },
              ]}
            >
              <StopDot pickup={false} />
              <T b={800} n={compact ? 18 : 20} lines={1} style={s.fill}>
                {drop
                  ? brief(drop.label)
                  : parcel
                    ? "Send it where?"
                    : "Where to?"}
              </T>
              <View style={styles.go}>
                <ArrowRight color="white" size={22} />
              </View>
            </Pressable>
            {pick && drop && (
              <Btn
                arrow
                title={parcel ? "See prices" : "See rides"}
                on={() => run(() => calculate())}
              />
            )}
          </>
        )}
      </View>
    );
  }
  function foot() {
    if (trip) return tripFoot(trip);
    if (rider)
      return (
        <Btn
          title={
            me!.online ? "Go offline" : paid ? "Go online" : "Get a rider pass"
          }
          soft={me!.online}
          arrow={!me!.online}
          on={() => (!paid && !me!.online ? open("pass") : online())}
        />
      );
    if (!readyToBook) return null;
    const old = tick >= quote!.expires;
    return (
      <Btn
        arrow
        title={
          old ? "Refresh fare" : parcel ? "Send by " + kind : "Book " + kind
        }
        on={() => run(old ? () => calculate() : book)}
      />
    );
  }

  const tx = b.payments.find((p) => p.ride === selected),
    pass = b.payments.find(
      (p) =>
        p.sub === p.id && p.state === "pending" && b.now - p.created < 1800,
    );
  function subscribe() {
    run(async () => {
      const p = await ask({ op: "pass" });
      if (demo) await ask({ op: "simulate", id: p.id });
      else await Linking.openURL(`${client.site}/pay/${p.id}`);
    });
  }
  function payUpi(link: string, otherwise: string) {
    if (demo) return err("UPI apps are off in the demo.");
    Linking.openURL(link).catch(() => err("No UPI app opened. " + otherwise));
  }
  function verify(id: string) {
    run(async () => {
      const v = await ask({ op: "verify", id });
      if (!v.paid)
        err("The payment has not arrived yet. Check again in a minute.");
    });
  }
  const claim = b.payments.find((p) => p.claimed),
    lastPass = b.payments.find((p) => !p.ride),
    byHand = !me.autopay && !!(b.settings.upi || claim);
  // A running auto-pay keeps the price it was approved for
  const start =
    b.payments.find((p) => p.id === me.autopay) ||
    (byHand ? claim : pass) ||
    ({ amount: b.price, days: b.days } as Payment);
  const terms = { amount: start.amount, days: start.days };
  const passLink = upiLink(
    b.settings.upi,
    "Rydkro",
    terms.amount,
    // The number finds the rider in the bank statement
    "Rydkro pass " + me.phone,
  );
  const needPass = claim
    ? "Waiting for Rydkro to confirm your payment"
    : byHand
      ? "Pay for your pass to go online"
      : "Start auto-pay to go online";
  const stars =
    (receipt?.customer === me.id ? receipt?.rating : receipt?.guest) || 0;
  const owed = tx && ["pending", "unpaid"].includes(tx.state);
  check.current = () => {
    if (pass && !demo) ask({ op: "verify", id: pass.id }).then(sync, () => {});
  };
  const titles = {
    home: "",
    trips: "Your trips",
    account: "Profile",
    pass: "Rider pass",
    pricing: "Fare type",
    route: parcel ? "Parcel" : "Plan a ride",
    receipt: receipt?.parcel ? "Parcel details" : "Ride details",
    report: "Trip support",
    finish: trip?.parcel ? "Parcel delivered?" : "End this ride?",
    cancel: trip?.parcel ? "Cancel parcel?" : "Cancel ride?",
    mode: "Choose mode",
    money: "Payments",
    inbox: "Notifications",
    name: "Your name",
    apply: "Become a rider",
    upi: "Your UPI ID",
    alerts: "Never miss a ride",
    receiver: "Receiver’s phone",
    logout: leaving ? "Ride safe, " + me.name.split(" ")[0] : "Sign out?",
    delete: "Delete account?",
    sure: question.title,
  };
  async function signOut() {
    let ready = false;
    await run(async () => {
      if (me!.online) await ask({ op: "online", online: false });
      ready = true;
    });
    if (!ready) return;
    leave(true);
    await away();
    client.logout?.();
  }
  const reasons = isDriver
    ? [
        "Passenger not at the pickup",
        "Passenger asked me to cancel",
        "Problem with my vehicle",
      ]
    : [
        "Waiting too long",
        "My plans changed",
        "Wrong pickup or destination",
        "Rider asked me to cancel",
      ];
  function pages(page: Page) {
    switch (page) {
      case "logout":
        return (
          <>
            <T c={muted}>
              {me!.online
                ? "This also takes you offline, so you won’t get ride requests."
                : "Your trips and payments stay saved."}
            </T>
            {!leaving && (
              <>
                <Btn title="Sign out" on={signOut} />
                <Btn title="Stay signed in" soft on={back} />
              </>
            )}
          </>
        );
      case "delete":
        return (
          <>
            <T n={15} c={muted}>
              This can’t be undone. Your name, phone, messages and saved trip
              locations will be deleted.
              {me!.approved &&
                " Your rider access and remaining pass days will end."}
            </T>
            <T n={15} c={muted}>
              We keep trip times, fares and payment references without your name
              for tax records.
            </T>
            <T b={700}>Type DELETE to confirm.</T>
            <Field
              accessibilityLabel="Confirm account deletion"
              autoCapitalize="characters"
              autoCorrect={false}
              value={text}
              onChangeText={input}
              placeholder="DELETE"
            />
            <Btn
              title="Delete my account"
              disabled={text.trim() !== "DELETE"}
              danger
              on={() => act("delete")}
            />
            <Btn title="Keep my account" soft on={back} />
          </>
        );
      case "receiver":
        return (
          <>
            <T c={muted}>
              Your rider can call them at the drop. Leave it empty if you will
              be there yourself.
            </T>
            <Field
              autoFocus
              accessibilityLabel="Receiver’s phone"
              keyboardType="phone-pad"
              placeholder="10-digit mobile number"
              maxLength={18}
              value={text}
              // Numbers copied from the contacts come with +91 and spaces
              onChangeText={(v) =>
                input(v.replace(/\D/g, "").replace(/^(0|91)(?=\d{10})/, ""))
              }
            />
            <Btn
              title="Save"
              disabled={!!text && !/^[6-9]\d{9}$/.test(text)}
              on={() => {
                reach(text);
                back();
              }}
            />
          </>
        );
      case "sure":
        return (
          <>
            <T c={muted}>{question.body}</T>
            <Btn
              title={question.yes}
              danger={!["received", "pass"].includes(question.op)}
              on={() =>
                act(question.op, { id: question.id, ...question.more }, back)
              }
            />
            <Btn title="Go back" soft on={back} />
          </>
        );
      case "mode":
        return (
          <>
            <Item
              icon={UserRound}
              title="Customer"
              selected={!rider}
              sub={
                me!.online ? "Switching will take you offline" : "Find a ride"
              }
              on={() => switchTo(false)}
            />
            {me!.approved ? (
              <Item
                icon={Navigation}
                title="Rider"
                selected={rider}
                sub={me!.vehicle + " · " + me!.plate}
                on={() => switchTo(true)}
              />
            ) : (
              join
            )}
          </>
        );
      case "name":
        return (
          <>
            <T c={muted}>This is the name your rider sees at pickup.</T>
            <Field
              autoFocus
              accessibilityLabel="Your name"
              autoComplete="name"
              autoCapitalize="words"
              maxLength={80}
              value={text}
              onChangeText={input}
            />
            <Btn
              title="Save"
              disabled={!text.trim() || text.trim() === me!.name}
              on={() => act("name", { name: text.trim() }, back)}
            />
          </>
        );
      case "apply":
        return (
          <>
            <T c={muted}>
              {me!.applied
                ? `Sent ${date(me!.applied)}. We’ll notify you after review. You can still update your details.`
                : "Choose your vehicle. We’ll verify your details before you go online."}
            </T>
            <Row>
              {b!.settings.vehicles.map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="radio"
                  accessibilityLabel={k}
                  accessibilityState={{ checked: papers.vehicle === k }}
                  onPress={() => fill({ ...papers, vehicle: k })}
                  style={[
                    s.card,
                    s.fill,
                    s.center,
                    { paddingHorizontal: 3, paddingVertical: 12, gap: 5 },
                    papers.vehicle === k && s.picked,
                  ]}
                >
                  <Vehicle kind={k} w={compact ? 56 : 70} />
                  <T b={800} n={16}>
                    {k}
                  </T>
                </Pressable>
              ))}
            </Row>
            <T b={700}>Vehicle number</T>
            <Field
              accessibilityLabel="Vehicle number"
              placeholder="HR 20 AB 1234"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={20}
              value={papers.plate}
              onChangeText={(plate) => fill({ ...papers, plate })}
            />
            <T b={700}>Driving licence number</T>
            <Field
              accessibilityLabel="Driving licence number"
              placeholder="Enter licence number"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={25}
              value={papers.licence}
              onChangeText={(licence) => fill({ ...papers, licence })}
            />
            <T b={700}>Your UPI ID</T>
            <Field
              accessibilityLabel="Your UPI ID"
              placeholder="name@bank"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              maxLength={100}
              value={papers.upi}
              onChangeText={(upi) => fill({ ...papers, upi })}
            />
            <T n={13} c={muted}>
              Customers pay you here directly. The fare never goes through
              Rydkro.
            </T>
            <Btn
              title={me!.applied ? "Send again" : "Send application"}
              arrow
              disabled={
                !papers.plate.trim() ||
                !papers.licence.trim() ||
                !papers.upi.trim()
              }
              on={() => act("apply", papers, back)}
            />
          </>
        );
      case "alerts":
        return (
          <>
            <T c={muted}>
              Turn these on so that a new ride reaches you, also when the phone
              is locked or another app is open.
            </T>
            {!needed && <LoadingRows />}
            {needed?.map((n) => (
              <Row key={n.id} style={s.card}>
                <View style={[s.fill, { gap: 4 }]}>
                  <T b={800}>{n.title}</T>
                  <T n={13} c={muted}>
                    {n.why}
                  </T>
                </View>
                {n.ok ? (
                  <View accessible accessibilityLabel={n.title + " is on"}>
                    <Check size={24} color={green} />
                  </View>
                ) : (
                  <Btn
                    title="Turn on"
                    small
                    on={() =>
                      run(async () => {
                        await (n.id === "alerts" ? register() : n.fix());
                        setNeeded(await client.needs!());
                      })
                    }
                  />
                )}
              </Row>
            ))}
            {!me!.online && needed?.[0].ok && paid && (
              <Btn
                title="Go online"
                arrow
                on={() => {
                  online();
                  open("home");
                }}
              />
            )}
          </>
        );
      case "upi":
        return (
          <>
            <T c={muted}>
              After a ride your phone shows a QR code with the exact fare. The
              money goes straight to this ID.
            </T>
            <Field
              autoFocus={!me!.upi}
              accessibilityLabel="Your UPI ID"
              placeholder="name@bank"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              maxLength={100}
              value={text}
              onChangeText={input}
            />
            {!!me!.upi && (
              <View style={[s.card, s.center]}>
                <Qr
                  size={190}
                  text={`upi://pay?pa=${me!.upi}&pn=${encodeURIComponent(me!.name)}&cu=INR`}
                />
                <T b={700}>{me!.upi}</T>
                <T n={13} c={muted} style={{ textAlign: "center" }}>
                  Scan it with another phone once to check that your own name
                  shows up.
                </T>
              </View>
            )}
            <Btn
              title="Save"
              disabled={!text.trim() || text.trim().toLowerCase() === me!.upi}
              on={() => act("upi", { upi: text })}
            />
          </>
        );
      case "inbox":
        return (
          <>
            {!demo && client.enable && (
              <Btn
                title={
                  me!.alerts ? "Turn off push" : "Enable push notifications"
                }
                on={() =>
                  run(async () => {
                    if (me!.alerts) await ask({ op: "push", token: "" });
                    else await register();
                  })
                }
              />
            )}
            {me!.inbox.some((n) => !n.read) && (
              <Pressable
                accessibilityRole="button"
                style={{ alignSelf: "flex-end", paddingVertical: 12 }}
                onPress={() => act("read")}
              >
                <T b={800} c={accent}>
                  Mark all as read
                </T>
              </Pressable>
            )}
            {!me!.inbox.length && (
              <Empty
                icon={Bell}
                title="You're all caught up"
                hint="Trip updates and payment alerts will appear here."
              />
            )}
            {me!.inbox.map((n, i) => {
              const linked = b!.rides.find((r) => r.id === n.ride);
              return (
                <Pressable
                  key={n.at + "-" + i}
                  disabled={!linked}
                  accessibilityRole={linked ? "button" : undefined}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                  onPress={() => {
                    if (!linked) return;
                    if (active(linked)) return open("home");
                    show(linked.id);
                    open("receipt");
                  }}
                >
                  <Row
                    g={14}
                    style={{ ...s.listRow, alignItems: "flex-start" }}
                  >
                    <View
                      style={[s.icon, !n.read && { backgroundColor: primary }]}
                    >
                      <Bell size={21} color={n.read ? ink : "white"} />
                    </View>
                    <View style={[s.fill, { gap: 3 }]}>
                      <T b={n.read ? 700 : 800} n={16}>
                        {n.title}
                      </T>
                      <T c={muted} style={{ lineHeight: 20 }}>
                        {n.body}
                      </T>
                      <T n={12} c={muted}>
                        {day(n.at)} · {clock(n.at)}
                      </T>
                    </View>
                    {linked && (
                      <View style={{ paddingTop: 14 }}>
                        <ChevronRight color={muted} size={16} />
                      </View>
                    )}
                  </Row>
                </Pressable>
              );
            })}
          </>
        );
      case "account":
        return (
          <>
            <Row g={14} style={{ paddingBottom: 16 }}>
              <Avatar name={me!.name} size={62} />
              <View style={[s.fill, { gap: 2 }]}>
                <T n={21} b={800} lines={2}>
                  {me!.name}
                </T>
                <T c={muted}>{demo ? "Demo account" : "+91 " + me!.phone}</T>
                <Stars of={me!.approved ? me!.rating : me!.guestRating} />
              </View>
              {!me!.approved && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Change name"
                  style={s.pill}
                  hitSlop={6}
                  onPress={() => {
                    open("name");
                    input(me!.name);
                  }}
                >
                  <T n={13} b={800}>
                    Edit
                  </T>
                </Pressable>
              )}
            </Row>
            <Item icon={History} title="Your trips" on={() => open("trips")} />
            <Item icon={Wallet} title="Payments" on={() => open("money")} />
            <Item
              icon={Bell}
              title="Notifications"
              sub={
                me!.inbox.some((n) => !n.read)
                  ? me!.inbox.filter((n) => !n.read).length + " unread"
                  : undefined
              }
              on={() => open("inbox")}
            />
            {me!.approved && (
              <Item
                icon={ArrowUpDown}
                title="Switch mode"
                sub={rider ? "Rider" : "Customer"}
                on={() => open("mode")}
              />
            )}
            {join}
            {me!.approved && (
              <>
                <Item
                  icon={Ticket}
                  title="Rider pass"
                  sub={
                    (me!.autopay ? "Auto-pay on · " : "") +
                    (paid
                      ? "Until " + day(me!.until) + " · " + clock(me!.until)
                      : "Inactive")
                  }
                  on={() => open("pass")}
                />
                {client.needs && (
                  <Item
                    icon={Phone}
                    title="Never miss a ride"
                    sub="Location, notifications, battery and closed app"
                    on={() => open("alerts")}
                  />
                )}
                <Item
                  icon={Wallet}
                  title="Your UPI ID"
                  sub={me!.upi || "Add it so customers can pay you by UPI"}
                  on={upi}
                />
              </>
            )}
            <View style={s.line} />
            {!!helpful && (
              <Item
                icon={MessageCircle}
                title={b!.settings.help ? "Help on WhatsApp" : "Help"}
                sub={b!.settings.help ? "+91 " + helpful : helpful}
                on={help}
              />
            )}
            {client.site &&
              (
                [
                  ["Terms and refunds", "/terms"],
                  ["Privacy policy", "/privacy"],
                  ["Contact us", "/contact"],
                ] as const
              ).map(([title, page]) => (
                <Item
                  key={page}
                  icon={ShieldCheck}
                  title={title}
                  on={() => Linking.openURL(client.site + page)}
                />
              ))}
            {client.logout && (
              <>
                <Item
                  icon={Trash}
                  danger
                  title="Delete account"
                  on={() => open("delete")}
                />
                <View style={{ marginTop: 15 }}>
                  <Btn title="Sign out" soft on={() => open("logout")} />
                </View>
              </>
            )}
          </>
        );
      case "pass":
        return (
          <>
            <Stub
              parts={[
                {
                  solid: true,
                  body: (
                    <Row>
                      <View style={[s.fill, { gap: 4 }]}>
                        <T n={26} b={800} c="white">
                          {paid
                            ? me!.trial_end > tick
                              ? "Free trial"
                              : "Active pass"
                            : "Pass required"}
                        </T>
                        <T b={700} c="white">
                          {paid
                            ? `Until ${day(me!.until)} · ${clock(me!.until)}`
                            : needPass + "."}
                        </T>
                      </View>
                      <Ticket color="white" size={42} />
                    </Row>
                  ),
                },
                {
                  solid: true,
                  body: (
                    <Row style={s.spread}>
                      <T n={22} b={800} c="white">
                        ₹{terms.amount} {byHand ? "for" : "every"} {terms.days}{" "}
                        days
                      </T>
                      {!byHand && (
                        <T b={700} c="white">
                          {me!.autopay ? "Auto-pay on" : "Auto-pay off"}
                        </T>
                      )}
                    </Row>
                  ),
                },
              ]}
            />
            {me!.autopay ? (
              <>
                <T n={20} b={800}>
                  Auto-pay is on
                </T>
                <T c={muted}>
                  Your UPI app pays by itself, next time around{" "}
                  {date(me!.until - 86400)}. It tells you the day before.
                </T>
                <Btn
                  title="Turn off auto-pay"
                  soft
                  danger
                  on={() =>
                    sure({
                      title: "Turn off auto-pay?",
                      body: "Your pass stays until its last day. After that you can’t go online until you renew it.",
                      yes: "Turn off",
                      op: "stop",
                      id: "",
                    })
                  }
                />
              </>
            ) : byHand ? (
              <>
                {claim ? (
                  <View style={s.card}>
                    <T n={20} b={800}>
                      Waiting for Rydkro to confirm your payment
                    </T>
                    <T c={muted}>
                      We check that your ₹{terms.amount} arrived. Then{" "}
                      {terms.days} days are added and you get a notification.
                    </T>
                  </View>
                ) : (
                  lastPass?.state === "failed" &&
                  !lastPass.sub && (
                    <View style={s.card}>
                      <T n={20} b={800} c={red}>
                        Payment not found
                      </T>
                      <T c={muted}>
                        We could not find your last ₹{lastPass.amount}. Try
                        again, or ask support if you did pay.
                      </T>
                    </View>
                  )
                )}
                {!!b!.settings.upi && (
                  <View style={[s.card, s.center]}>
                    <T n={20} b={800} style={{ textAlign: "center" }}>
                      {claim && "Not paid yet? "}Pay ₹{terms.amount} to Rydkro
                    </T>
                    <Qr size={190} text={passLink} />
                    <T b={700} selectable>
                      {b!.settings.upi}
                    </T>
                    <T n={13} c={muted} style={{ textAlign: "center" }}>
                      Pay on this phone, or scan the code with another one.
                    </T>
                    <Btn
                      title="Open UPI app"
                      soft
                      on={() =>
                        payUpi(passLink, "Pay to the UPI ID shown here.")
                      }
                    />
                  </View>
                )}
                {!claim && (
                  <>
                    <T c={muted}>
                      You keep the full fare of every ride.
                      {paid &&
                        ` Paying now adds ${terms.days} days to your current pass.`}
                    </T>
                    <Btn
                      title={`I paid ₹${terms.amount}`}
                      on={() =>
                        sure({
                          title: `Did you pay ₹${terms.amount} for ${terms.days} days?`,
                          body: "Pay first, then tell us. Your pass starts once we see the money in our bank.",
                          yes: "Yes, I paid",
                          op: "pass",
                          id: "",
                          more: { paid: true, ...terms },
                        })
                      }
                    />
                  </>
                )}
              </>
            ) : (
              <>
                <T c={muted}>
                  Approve it once in your UPI app. The first ₹{terms.amount} is
                  paid right then. After that it’s taken by itself shortly
                  before your pass ends, until you turn it off.
                </T>
                <T c={muted}>
                  You keep the full fare of every ride.
                  {paid &&
                    ` Starting now adds ${terms.days} days to your current pass.`}
                </T>
                <Btn
                  title={
                    demo
                      ? "Simulate auto-pay"
                      : pass
                        ? "Continue payment"
                        : "Start auto-pay"
                  }
                  on={subscribe}
                  arrow
                />
                {pass && !demo && (
                  <Btn title="Check payment" soft on={() => verify(pass.id)} />
                )}
              </>
            )}
          </>
        );
      case "pricing":
        return (
          <>
            <T c={muted}>
              {quote?.options[0]?.zone} · {fare && km(fare)} ·{" "}
              {fare && mins(fare)}
            </T>
            {(["km", "hour", "day"] as Unit[]).map((u, i) => (
              <Pressable
                key={u}
                accessibilityRole="radio"
                accessibilityState={{ checked: unit === u }}
                onPress={() => {
                  setUnit(u);
                  setUnits(1);
                }}
                style={[s.card, unit === u && s.picked]}
              >
                <Row style={s.spread}>
                  <T b={800} c={ink}>
                    {["Distance", "Hourly", "Daily"][i]}
                  </T>
                  <Radio selected={u === unit} />
                </Row>
                <T n={13} c={muted}>
                  {
                    [
                      "By road distance",
                      "Choose 1 to 24 hours",
                      "Choose 1 to 7 days",
                    ][i]
                  }
                </T>
              </Pressable>
            ))}
            {unit !== "km" && (
              <Row style={s.spread}>
                <Btn
                  title="−"
                  soft
                  disabled={units === 1}
                  on={() => setUnits(units - 1)}
                />
                <T b={800}>
                  {units} {unit}
                  {units > 1 ? "s" : ""}
                </T>
                <Btn
                  title="+"
                  soft
                  disabled={units >= (unit === "hour" ? 24 : 7)}
                  on={() => setUnits(units + 1)}
                />
              </Row>
            )}
            <Btn
              title="Show fares"
              on={() =>
                run(async () => {
                  await calculate(plan, unit, units);
                  back();
                })
              }
            />
          </>
        );
      case "finish":
        return (
          <>
            <T n={24} b={800}>
              ₹{trip?.fare.amount} due after the ride
            </T>
            <T>
              Confirm the stop with your passenger. The agreed fare stays the
              same if you end early.
            </T>
            <Field
              value={text}
              onChangeText={input}
              accessibilityLabel="Reason if ending early"
              placeholder="Reason if ending early"
              maxLength={180}
            />
            <Btn
              title="End ride and request payment"
              on={() =>
                run(async () => {
                  // The last stored position can lag the real stop
                  await gps(false).catch(() => {});
                  await ask({ op: "finish", id: trip!.id, reason: text });
                })
              }
            />
            <Btn soft title="Continue ride" on={back} />
          </>
        );
      case "trips":
        return (
          <>
            {!b!.rides.length && (
              <Empty
                icon={History}
                title="No trips yet"
                hint="Completed and cancelled trips will appear here."
              />
            )}
            {b!.rides.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="button"
                onPress={() => {
                  show(r.id);
                  open("receipt");
                }}
                style={({ pressed }) => [
                  styles.trip,
                  pressed && { transform: [{ scale: 0.98 }] },
                ]}
              >
                <Row g={12}>
                  <Vehicle
                    kind={r.fare.vehicle}
                    w={compact ? 48 : 60}
                    parcel={r.parcel}
                  />
                  <View style={[s.fill, { gap: 2 }]}>
                    <T b={800} n={16} lines={1}>
                      {brief(r.to.label)}
                    </T>
                    <T c={muted} n={13} lines={1}>
                      From {brief(r.from.label)}
                    </T>
                    <T c={muted} n={13}>
                      {day(r.created)} · {clock(r.created)}
                    </T>
                  </View>
                  {r.status === "completed" ? (
                    <T b={800} n={19}>
                      ₹{r.fare.amount}
                    </T>
                  ) : (
                    <T n={13} b={700} c={muted}>
                      {active(r)
                        ? "Now"
                        : r.status === "unmatched"
                          ? "No rider"
                          : "Cancelled"}
                    </T>
                  )}
                </Row>
              </Pressable>
            ))}
          </>
        );
      case "money":
        return (
          <>
            {rider && (
              <View style={{ marginBottom: 10 }}>
                <Stub
                  parts={[
                    {
                      solid: true,
                      body: (
                        <>
                          <T b={700} c="white">
                            Today's earnings
                          </T>
                          <T n={42} b={800} c="white">
                            ₹{earnings}
                          </T>
                        </>
                      ),
                    },
                    {
                      solid: true,
                      body: (
                        <Row>
                          {[7, 30].map((days) => (
                            <View key={days} style={s.fill}>
                              <T n={13} c="white">
                                {days} days
                              </T>
                              <T n={22} b={800} c="white">
                                ₹{earned(days)}
                              </T>
                            </View>
                          ))}
                        </Row>
                      ),
                    },
                  ]}
                />
              </View>
            )}
            {!b!.payments.length && (
              <Empty
                icon={Wallet}
                title="No payments yet"
                hint="Your payment history will appear here."
              />
            )}
            {b!.payments.map((p) => {
              const expanded = expandedPayment === p.id;
              return (
                <View key={p.id} style={s.listRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    onPress={() => expandPayment(expanded ? "" : p.id)}
                  >
                    <Row g={14}>
                      <View style={[s.icon]}>
                        {p.ride ? (
                          <Banknote size={21} color={ink} />
                        ) : (
                          <Ticket size={21} color={ink} />
                        )}
                      </View>
                      <View style={[s.fill, { gap: 3 }]}>
                        <T b={800} n={16}>
                          {!p.ride
                            ? "Rider pass"
                            : b!.rides.find((r) => r.id === p.ride)?.parcel
                              ? "Parcel fare"
                              : "Ride fare"}
                        </T>
                        <T c={muted} n={13}>
                          {day(p.created)} ·{" "}
                          <T
                            c={
                              ["pending", "unpaid", "failed"].includes(p.state)
                                ? accent
                                : p.paid
                                  ? green
                                  : muted
                            }
                            n={13}
                            b={700}
                          >
                            {paymentStatus(p)}
                          </T>
                        </T>
                      </View>
                      <T n={18} b={800}>
                        ₹{p.amount}
                      </T>
                      <ChevronDown
                        size={16}
                        color={muted}
                        style={{
                          transform: [{ rotate: expanded ? "180deg" : "0deg" }],
                        }}
                      />
                    </Row>
                  </Pressable>
                  {expanded && (
                    <Rise style={{ gap: 10, paddingTop: 8 }}>
                      <T n={13} c={muted}>
                        Reference {(p.sub && p.order) || p.id}
                      </T>
                      {p.ride ? (
                        <Btn
                          small
                          soft
                          title="View trip"
                          on={() => {
                            show(p.ride);
                            open("receipt");
                          }}
                        />
                      ) : (
                        p.state === "pending" &&
                        !!p.sub &&
                        !demo && (
                          <Btn
                            small
                            soft
                            title="Check payment"
                            on={() => verify(p.id)}
                          />
                        )
                      )}
                    </Rise>
                  )}
                </View>
              );
            })}
          </>
        );
      case "receipt":
        return receipt ? (
          <>
            <View style={{ alignItems: "center", gap: 4, paddingBottom: 4 }}>
              <Rise pop i={3}>
                <View
                  style={[
                    s.center,
                    styles.done,
                    receipt.status !== "completed" && { backgroundColor: ink },
                  ]}
                >
                  {receipt.status === "completed" ? (
                    <Check size={34} color="white" />
                  ) : (
                    <X size={30} color="white" />
                  )}
                </View>
              </Rise>
              <T b={800} n={24} style={{ textAlign: "center" }}>
                {receipt.status === "completed"
                  ? receipt.parcel
                    ? // Ended early, so it may not have arrived
                      receipt.reason
                      ? "Parcel trip ended"
                      : "Parcel delivered"
                    : "Trip complete"
                  : receipt.status === "unmatched"
                    ? "No rider accepted"
                    : receipt.parcel
                      ? "Parcel cancelled"
                      : "Trip cancelled"}
              </T>
              <T n={13} c={muted}>
                {date(receipt.created)} · {clock(receipt.created)} · #
                {receipt.id.slice(-6)}
              </T>
              {!!receipt.reason && (
                <T c={muted} style={{ textAlign: "center" }}>
                  {receipt.reason}
                </T>
              )}
            </View>
            <Stub
              parts={[
                {
                  body: (
                    <View style={{ gap: 10 }}>
                      <Road
                        kind={receipt.fare.vehicle}
                        parcel={receipt.parcel}
                        stops={receipt.via.length}
                        progress={receipt.status === "completed" ? 1 : 0}
                      />
                      {receipt.via.length ? (
                        rows([receipt.from, ...receipt.via, receipt.to])
                      ) : (
                        <Ends from={receipt.from.label} to={receipt.to.label} />
                      )}
                    </View>
                  ),
                },
                {
                  body: (
                    <Row style={s.spread}>
                      <View style={[s.fill, { gap: 2 }]}>
                        <T b={800}>
                          {receipt.status === "completed"
                            ? "Agreed fare"
                            : "No charge"}
                        </T>
                        <T n={13} c={muted}>
                          {km(receipt.fare)} · {billing(receipt.fare)}
                        </T>
                        {tx && (
                          <T
                            n={13}
                            c={
                              tx.paid
                                ? green
                                : tx.state === "waived"
                                  ? muted
                                  : accent
                            }
                            b={800}
                          >
                            {paymentStatus(tx)}
                          </T>
                        )}
                      </View>
                      <T n={30} b={800}>
                        ₹
                        {receipt.status === "completed"
                          ? receipt.fare.amount
                          : 0}
                      </T>
                    </Row>
                  ),
                },
              ]}
            />
            {owed && tx.payer === me!.id && (
              <View style={s.card}>
                <T n={20} b={800}>
                  Pay ₹{tx.amount} to {tx.payee}
                </T>
                <T c={muted}>
                  Scan the QR code on their phone, or pay in cash.
                  {tx.state === "unpaid" && " They say it has not arrived yet."}
                </T>
                {!!tx.upi && (
                  <>
                    <T b={700} selectable>
                      {tx.upi}
                    </T>
                    <Btn
                      title="Open UPI app"
                      on={() =>
                        payUpi(
                          upiLink(tx.upi!, tx.payee!, tx.amount),
                          "Scan the QR code or pay in cash.",
                        )
                      }
                    />
                    <T n={13} c={muted}>
                      Check the name in your UPI app before you pay.
                    </T>
                  </>
                )}
              </View>
            )}
            {owed && tx.user === me!.id && (
              <>
                <View style={[s.card, s.center]}>
                  {me!.upi ? (
                    <>
                      <T n={20} b={800}>
                        Show this to your customer
                      </T>
                      <Qr
                        size={compact ? 200 : 240}
                        text={upiLink(me!.upi, me!.name, tx.amount)}
                      />
                      <T n={24} b={800}>
                        ₹{tx.amount}
                      </T>
                      <T c={muted}>{me!.upi}</T>
                    </>
                  ) : (
                    <>
                      <T n={20} b={800}>
                        Collect ₹{tx.amount} in cash
                      </T>
                      <Btn title="Add your UPI ID" soft small on={upi} />
                    </>
                  )}
                </View>
                <Btn
                  title={`I received ₹${tx.amount}`}
                  on={() =>
                    sure({
                      title: `Did you get ₹${tx.amount}?`,
                      body: "Check your cash or your UPI app first. This can’t be changed later.",
                      yes: "Yes, I got it",
                      op: "received",
                      id: receipt.id,
                    })
                  }
                />
                {tx.state === "pending" && (
                  <Btn
                    soft
                    danger
                    title="Customer did not pay"
                    on={() =>
                      sure({
                        title: "Customer did not pay?",
                        body: "We tell the customer that the money has not arrived. They can’t book again until you confirm it.",
                        yes: "Not paid",
                        op: "unpaid",
                        id: receipt.id,
                      })
                    }
                  />
                )}
              </>
            )}
            {receipt.status === "completed" && (
              <>
                <T b={800} n={17} style={{ textAlign: "center" }}>
                  {stars
                    ? "Your rating"
                    : receipt.customer === me!.id
                      ? "Rate your rider"
                      : "Rate your customer"}
                </T>
                <Row g={4} style={{ justifyContent: "center" }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Pressable
                      key={n}
                      accessibilityRole="button"
                      accessibilityLabel={`Rate ${n} of 5`}
                      disabled={!!stars}
                      style={[s.center, { width: 52, height: 48 }]}
                      onPress={() =>
                        act("review", { id: receipt.id, rating: n })
                      }
                    >
                      {/* A new key lets the chosen stars pop in one by one */}
                      <Rise key={"" + (stars >= n)} pop i={n}>
                        <Star
                          size={36}
                          color={stars >= n ? orange : "#C6CDD6"}
                        />
                      </Rise>
                    </Pressable>
                  ))}
                </Row>
              </>
            )}
            {!rider &&
              receipt.customer === me!.id &&
              !owed &&
              !!receipt.from.lat && (
                <Btn
                  title={
                    receipt.status === "completed" ? "Book again" : "Try again"
                  }
                  soft
                  on={() => {
                    const { from, via, to, fare } = receipt;
                    const points = [from, ...via, to];
                    run(async () => {
                      await calculate(
                        points,
                        fare.unit || "km",
                        fare.units || 1,
                        receipt.parcel,
                      );
                      send(receipt.parcel);
                      reach(receipt.receiver || "");
                      travel(points);
                      open("home");
                    });
                  }}
                />
              )}
            <Btn title="Done" on={back} soft={!!owed} />
            <Pressable
              accessibilityRole="button"
              disabled={!!receipt.issue && !receipt.resolved}
              onPress={() => report(receipt)}
              style={[s.center, { minHeight: 44 }]}
            >
              <T b={700} c={muted}>
                {receipt.issue && !receipt.resolved
                  ? "Support request open"
                  : "Report a problem"}
              </T>
            </Pressable>
          </>
        ) : (
          <>
            <Empty
              icon={History}
              title="Nothing left to do here"
              hint="This trip is older than the ones shown in the app."
            />
            <Btn title="Done" on={back} />
          </>
        );
      case "report":
      case "cancel":
        return (
          <>
            {page === "report" && (
              <Btn
                danger
                title="Emergency · Call 112"
                on={() => phone("112")}
              />
            )}
            {page === "cancel" && approaching && !isDriver && (
              <Btn title="Find another rider" on={() => act("another")} />
            )}
            {page === "cancel" &&
              reasons.map((why) => (
                <Pressable
                  key={why}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: text === why }}
                  onPress={() => {
                    input(why);
                    err("");
                  }}
                  style={[
                    s.card,
                    { paddingVertical: 14 },
                    text === why && s.picked,
                  ]}
                >
                  <Row>
                    <T style={s.fill} b={700} c={ink}>
                      {why}
                    </T>
                    <Radio selected={text === why} />
                  </Row>
                </Pressable>
              ))}
            <Field
              value={page === "cancel" && reasons.includes(text) ? "" : text}
              onChangeText={(v) => {
                input(v);
                err("");
              }}
              accessibilityLabel={
                page === "cancel" ? "Another reason" : "What happened?"
              }
              placeholder={
                page === "cancel" ? "Another reason" : "What happened?"
              }
              maxLength={200}
              style={{
                minHeight: page === "cancel" ? 60 : 120,
                textAlignVertical: "top",
              }}
              multiline
            />
            <Btn
              title={
                page === "report" ? "Submit issue" : "Confirm cancellation"
              }
              danger={page === "cancel"}
              on={() =>
                !text.trim()
                  ? err(
                      page === "cancel"
                        ? "Choose a reason first"
                        : "Write a few words first",
                    )
                  : page === "report"
                    ? act("report", { id: selected, issue: text }, back)
                    : act("cancel", { reason: text })
              }
            />
            <Btn title="Go back" on={back} soft />
          </>
        );
    }
  }
  const banner =
    error ||
    (page === "home" && !trip && dismissed !== b.settings.message
      ? b.settings.message
      : "");
  const head = (right?: ReactNode, leave = back) => (
    <Row
      g={12}
      style={{
        paddingHorizontal: 20,
        paddingTop: top + 12,
        paddingBottom: 12,
      }}
    >
      <Round icon={ArrowLeft} label="Back" on={leave} />
      <T b={800} style={s.fill} n={compact ? 18 : 22} lines={2}>
        {titles[under]}
      </T>
      {under === "account" && (
        <Round
          icon={RefreshCw}
          size={18}
          label="Refresh profile"
          on={() => sync()}
        />
      )}
      {right}
    </Row>
  );
  const wide = trip && (approaching || trip.status === "started") && !overview;
  const pricesShown = under === "home" && !trip && !rider && !!quote;
  const buttons = under === "home" && !quoting && foot();
  return (
    <Avoid>
      <View
        style={{ flex: 1, paddingBottom: bottom }}
        onLayout={({ nativeEvent: { layout } }) =>
          setCompact(layout.width < 345 || layout.height < 690)
        }
      >
        <View
          style={s.fill}
          aria-hidden={popup}
          importantForAccessibility={popup ? "no-hide-descendants" : "auto"}
        >
          {under === "home" ? (
            <View style={[s.fill, { overflow: "hidden" }]}>
              <View
                testID="ride-map"
                style={{
                  flex: 1,
                  minHeight: top + 70,
                  backgroundColor: mapColors.land,
                  overflow: "hidden",
                }}
              >
                <Map
                  demo={demo}
                  reset={reset}
                  rider={rider}
                  top={top}
                  stage={mapStage}
                  radius={searching ? trip?.radius : undefined}
                  vehicle={
                    trip?.fare.vehicle || (rider ? me.vehicle : fare?.vehicle)
                  }
                  overview={overview}
                  from={trip?.from || (!rider ? pick : undefined)}
                  via={trip?.via || (!rider ? via : [])}
                  to={trip?.to || (!rider ? drop : undefined)}
                  nearby={near?.nearby || []}
                  driver={
                    trip?.position ||
                    (rider ? (me.online || demo ? me.pos : pick) : undefined)
                  }
                  line={trip?.fare.route.line || fare?.route.line}
                  pick={
                    !trip && !rider
                      ? (p) => {
                          end(p);
                          setQuote(undefined);
                          nameOf(client, p).then((label) =>
                            end((x) => (x === p ? { ...p, label } : x)),
                          );
                        }
                      : undefined
                  }
                />
                <Row
                  style={{
                    ...s.spread,
                    position: "absolute",
                    top: top + 10,
                    left: 16,
                    right: 16,
                  }}
                >
                  {pricesShown ? (
                    <Round float icon={ArrowLeft} label="Back" on={clear} />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        s.glass,
                        pressed && { transform: [{ scale: 0.96 }] },
                      ]}
                      onPress={() => (trip ? report(trip) : open("mode"))}
                    >
                      <Row g={7}>
                        {trip ? (
                          <ShieldCheck color={green} size={20} />
                        ) : (
                          <Mark size={26} />
                        )}
                        <T n={15} b={800}>
                          {trip
                            ? "Safety"
                            : rider
                              ? "Rider"
                              : me.approved
                                ? "Customer"
                                : "Rydkro"}
                        </T>
                        {!trip && <ChevronDown size={15} color={ink} />}
                      </Row>
                    </Pressable>
                  )}
                  <Row g={8}>
                    {/* No room for it on a narrow phone; the profile has it too */}
                    {!!helpful && (trip || !compact) && (
                      <Round
                        float
                        icon={MessageCircle}
                        label="Help"
                        on={help}
                      />
                    )}
                    {!trip ? (
                      <>
                        <Round
                          float
                          icon={Bell}
                          label="Notifications"
                          on={() => open("inbox")}
                        >
                          {me.inbox.some((n) => !n.read) && (
                            <View style={[s.tiny, styles.news]} />
                          )}
                        </Round>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Profile"
                          onPress={() => open("account")}
                          hitSlop={3}
                          style={({ pressed }) => [
                            s.tile,
                            s.float,
                            pressed && { transform: [{ scale: 0.92 }] },
                          ]}
                        >
                          <Avatar name={me.name} size={36} />
                        </Pressable>
                      </>
                    ) : (
                      !["offered", "searching", "confirming"].includes(
                        trip.status,
                      ) && (
                        <Round
                          float
                          icon={Share2}
                          size={19}
                          label="Share trip"
                          on={() => share(trip)}
                        />
                      )
                    )}
                  </Row>
                </Row>
                {!trip &&
                  !rider &&
                  !due &&
                  b.settings.bookings &&
                  !pricesShown && (
                    <Pressable
                      accessibilityRole="button"
                      style={[
                        s.glass,
                        {
                          position: "absolute",
                          bottom: 44,
                          left: 16,
                          minHeight: 40,
                        },
                      ]}
                      onPress={() => (pick ? refreshNear(pick) : locate())}
                    >
                      <Row g={7}>
                        <View
                          style={[
                            s.tiny,
                            { backgroundColor: near?.count ? green : orange },
                          ]}
                        />
                        <T b={700} n={13}>
                          {near?.unserved
                            ? "Outside service area"
                            : near
                              ? near.count + " nearby · 5 km"
                              : "Find riders"}
                        </T>
                      </Row>
                    </Pressable>
                  )}
                <View style={{ position: "absolute", right: 16, bottom: 44 }}>
                  <Round
                    float
                    icon={wide ? MapPinned : LocateFixed}
                    label={
                      wide
                        ? "Show full route"
                        : mapStage === "location" && !rider
                          ? "Use my location for pickup"
                          : "Recenter map"
                    }
                    on={() => {
                      if (trip && (approaching || trip.status === "started"))
                        setOverview((v) => !v);
                      else if (mapStage === "location" && !rider && !demo)
                        locate();
                      center((n) => n + 1);
                    }}
                  />
                </View>
              </View>
              {starting ? (
                <Drawer
                  top={top}
                  peek={2}
                  head={<Rise>{homeCustomer()}</Rise>}
                  rows={pick && !drop ? again : []}
                />
              ) : (
                <View
                  style={[
                    s.sheet,
                    {
                      maxHeight: trip
                        ? compact
                          ? "72%"
                          : "78%"
                        : pricesShown
                          ? "72%"
                          : "66%",
                      flexShrink: 1,
                    },
                  ]}
                >
                  {trip &&
                    (trip.status === "confirming" ||
                      (isDriver && trip.status === "offered")) && (
                      <Drain
                        left={Math.max(0, trip.expires - tick)}
                        of={
                          trip.status === "offered"
                            ? 20
                            : b.settings.confirm_seconds
                        }
                      />
                    )}
                  <ScrollView
                    key={
                      trip?.status ||
                      (rider
                        ? "rider"
                        : quote || quoting
                          ? "fares"
                          : "customer")
                    }
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                  >
                    <Rise immediate={!!trip}>
                      {trip
                        ? onTrip(trip)
                        : rider
                          ? homeRider()
                          : homeCustomer()}
                    </Rise>
                  </ScrollView>
                  {buttons && (
                    <View style={[s.footer, { gap: 4 }]}>{buttons}</View>
                  )}
                </View>
              )}
            </View>
          ) : (
            <View style={s.fill}>
              {under !== "route" && head()}
              {under === "route" ? (
                <Rise from={70} style={s.fill}>
                  <RoutePicker
                    client={client}
                    points={plan}
                    focus={focus}
                    head={head}
                    recent={recent}
                    next={parcel ? "See prices" : "See rides"}
                    locate={(take) =>
                      run(async () => {
                        if (demo) return take(places[0]);
                        const p = await client.locate!();
                        const label = await nameOf(client, p);
                        take(label === "Pinned location" ? p : { ...p, label });
                      })
                    }
                    submit={(list) =>
                      run(async () => {
                        // The address of the pickup may have come in the meantime
                        const points = list.map((p) =>
                          pick && p.lat === pick.lat && p.lng === pick.lng
                            ? pick
                            : p,
                        );
                        await calculate(points);
                        travel(points);
                        center((n) => n + 1);
                        back();
                      })
                    }
                  />
                </Rise>
              ) : (
                <ScrollView
                  key={under}
                  contentContainerStyle={s.pad}
                  keyboardShouldPersistTaps="handled"
                >
                  <Rise
                    style={{
                      gap: ["account", "money", "trips", "inbox"].includes(
                        under,
                      )
                        ? 0
                        : 14,
                    }}
                  >
                    {pages(under)}
                  </Rise>
                </ScrollView>
              )}
            </View>
          )}
          {!!net && (
            <View
              accessibilityLiveRegion="polite"
              style={{ backgroundColor: ink, padding: 9 }}
            >
              <T n={13} b={700} c="white" style={{ textAlign: "center" }}>
                {net === "off"
                  ? "No internet. Showing your last update."
                  : "Slow connection. Still loading."}
              </T>
            </View>
          )}
        </View>
        <Popup
          id={popup ? page : ""}
          title={titles[page]}
          top={top}
          bottom={bottom}
          shut={shut}
        >
          {popup && pages(page)}
        </Popup>
        {!!banner && (
          <Rise
            key={banner}
            style={{ position: "absolute", top: top + 68, left: 14, right: 14 }}
          >
            <Pressable
              onPress={() => {
                if (error) err("");
                else dismiss(b.settings.message);
              }}
              accessibilityRole="button"
              accessibilityHint="Dismiss"
              accessibilityLiveRegion="polite"
              style={{
                backgroundColor: error ? red : ink,
                padding: 15,
                borderRadius: 22,
                boxShadow: "0 6px 18px #17213133",
              }}
            >
              <Row>
                <T n={14} b={700} style={s.fill} c="white">
                  {banner}
                </T>
                <X size={14} color="white" />
              </Row>
            </Pressable>
          </Rise>
        )}
        {busy && !(quoting && page === "home") && (
          <View
            collapsable={false}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* Quick requests finish before the spinner would show */}
            <Rise pop i={6} style={s.glass}>
              <Wait />
            </Rise>
          </View>
        )}
      </View>
    </Avoid>
  );
}
