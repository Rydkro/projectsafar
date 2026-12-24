import React, { useEffect, useRef, useState } from "react";
import {
  View,
  ScrollView,
  Pressable,
  AppState,
  BackHandler,
  Linking,
  Platform,
  Share,
  ActivityIndicator,
} from "react-native";
import {
  ArrowLeft,
  ArrowUpDown,
  Banknote,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  CircleUserRound,
  History,
  House,
  LocateFixed,
  MapPin,
  MapPinned,
  MessageCircle,
  Navigation,
  Phone,
  RefreshCw,
  Route,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Ticket,
  Trash,
  UserRound,
  Wallet,
  X,
} from "./Icons";
import { Avoid, Btn, Row, Field, Item, T, s } from "./UI";
import { Rise, Scene, away } from "./Motion";
import {
  Vehicle,
  Mark,
  RoadArt,
  saffron,
  orange,
  green,
  ink,
  muted,
  red,
  border,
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
  date,
  clock,
  km,
  mins,
  active,
} from "./data";
import Map from "./Map";
import { ring } from "./AlertTone";
import { Unit, Fare } from "./data";
function billing(f: Fare) {
  return f.unit === "km" || !f.unit
    ? "Distance"
    : f.units + " " + f.unit + (f.units === 1 ? "" : "s");
}
import Avatar from "./Avatar";
function Stars({ of }: { of?: Rating }) {
  if (!of?.count) return null;
  return (
    <Row g={4}>
      <Star size={13} color={saffron} />
      <T n={12} b={700}>
        {of.stars.toFixed(1)} · {of.count}{" "}
        {of.count === 1 ? "rating" : "ratings"}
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
  | "logout"
  | "delete";
export default function Mobile({
  client,
  top = 0,
  bottom = 0,
}: {
  client: Client;
  top?: number;
  bottom?: number;
}) {
  const { ask, demo, preview } = client;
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
    [quote, setQuote] = useState<Quote>(),
    [kind, select] = useState<Kind>("Bike");
  const [unit, setUnit] = useState<Unit>("km"),
    [units, setUnits] = useState(1);
  function pricing() {
    setUnit(quote?.options[0]?.unit || "km");
    setUnits(quote?.options[0]?.units || 1);
    open("pricing");
  }
  const [focus, choose] = useState<"from" | "to">("to"),
    [q, query] = useState(""),
    [results, list] = useState<Point[]>([]),
    [text, input] = useState(""),
    [selected, show] = useState(""),
    [reset, center] = useState(0);
  const [papers, fill] = useState({
    vehicle: "Bike" as Kind,
    plate: "",
    licence: "",
  });
  const [dismissed, dismiss] = useState("");
  const [near, nearby] = useState<{
      unserved?: boolean;
      count: number;
      nearby: Board["nearby"];
    }>(),
    [tick, time] = useState(0);
  const polling = useRef(true);
  const startup = useRef(false),
    last = useRef(""),
    seq = useRef(0),
    applied = useRef(0),
    working = useRef(false);
  function open(p: Page) {
    err("");
    input("");
    go(p);
  }
  const hour = useRef(0);
  const lost = useRef("");
  const version = useRef<number | undefined>(undefined);
  async function sync() {
    const n = ++seq.current;
    try {
      const data: Board & { version?: number; unchanged?: boolean } = await ask(
        { op: "snapshot", version: version.current, hour: hour.current },
      );
      // Slow replies overlap; dropping all but the newest would never show any
      if (n <= applied.current) return;
      applied.current = n;
      const old = lost.current;
      lost.current = "";
      if (old) err((m) => (m === old ? "" : m));
      time(data.now);
      if (data.unchanged) return;
      version.current = data.version;
      hour.current = Math.floor((data.now + 19800) / 3600);
      let ride = data.rides.find(active);
      if (!data.me.approved && !ride) mode(false);
      if (ride) {
        // A search moves in and out of "offered" while the customer may be typing
        const token =
          ride.id + (ride.status === "searching" ? "offered" : ride.status);
        if (token !== last.current) {
          last.current = token;
          mode(ride.rider === data.me.id);
          go("home");
          input("");
          err("");
          setQuote(undefined);
        }
      } else if (last.current) {
        const finished = data.rides.find((r) => last.current.startsWith(r.id));
        if (finished) {
          show(finished.id);
          go("receipt");
          input("");
          err("");
        }
        last.current = "";
      }
      if (!startup.current) {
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
          await calculate(places[0], places[1]).catch((e) => err(e.message));
      }
      polling.current = !!(
        preview ||
        ride ||
        data.me.online ||
        data.payments.some(
          (p) =>
            !p.paid &&
            p.state === "pending" &&
            ((p.ride && p.payer === data.me.id) || data.now - p.created < 1800),
        )
      );
      set(data);
      time(data.now);
    } catch (e: any) {
      if (e.message === "Sign in again" && client.logout) client.logout();
      else {
        polling.current = true;
        lost.current = e.message;
        err(e.message);
      }
    }
  }
  async function run(f: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    wait(true);
    err("");
    try {
      await f();
      await sync();
    } catch (e: any) {
      // The server may have done it and only the reply was lost
      polling.current = true;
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
        if (!working.current && polling.current) sync();
      },
      preview ? 850 : 1800,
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
      origin((p) => (keep && p) || pos);
      if (!keep) setQuote(undefined);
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
      client
        .watch(send, fail)
        .then((f) => {
          if (ended) f();
          else stop = f;
        })
        .catch(fail);
      h = setInterval(() => {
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
  useEffect(() => {
    if (Platform.OS !== "android" || page === "home") return;
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => h.remove();
  }, [page, !!trip]);
  useEffect(() => {
    const h = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sync();
        if (!rider && !trip && pick) refreshNear(pick);
      }
    });
    return () => h.remove();
  }, [rider, trip?.id, pick, client]);
  useEffect(() => {
    if (["inbox", "money", "pass", "account", "receipt", "mode"].includes(page))
      sync();
  }, [page]);

  function refreshNear(p: Point) {
    ask({ op: "nearby", pos: p })
      .then(nearby)
      .catch((e) => err(e.message));
  }
  useEffect(() => {
    if (pick && !rider && !trip) refreshNear(pick);
  }, [pick?.lat, pick?.lng, rider, !!trip]);
  useEffect(() => {
    let live = true;
    list([]);
    if (page !== "route") return;
    if (demo) {
      list(
        places.filter((p) =>
          (p.label + " " + p.address).toLowerCase().includes(q.toLowerCase()),
        ),
      );
      return;
    }
    const timer = setTimeout(() => {
      if (q.trim().length >= 3)
        ask({ op: "places", query: q })
          .then((v) => {
            if (live) list(v.places);
          })
          .catch((e) => err(e.message));
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, page, focus]);
  async function calculate(
    a = pick,
    z = drop,
    basis: Unit = quote?.options[0]?.unit || "km",
    count = quote?.options[0]?.units || 1,
  ) {
    if (!a || !z) throw Error("Choose pickup and destination");
    const v: Quote = await ask({
      op: "quote",
      from: a,
      to: z,
      unit: basis,
      units: count,
    });
    setQuote(v);
    select(
      v.options.some((f) => f.vehicle === kind) ? kind : v.options[0].vehicle,
    );
  }
  async function book() {
    try {
      await ask({ op: "book", id: quote!.id, vehicle: kind });
    } catch (e: any) {
      if (e.message !== "Refresh your fare before booking") throw e;
      // The server dropped this quote: a restart, a zone change or a newer quote elsewhere
      await calculate();
      throw Error("Your fare was refreshed. Check it and book again.");
    }
  }
  if (!b || !me)
    return (
      <View style={[s.wrap, s.center, { gap: 18, padding: 20 }]}>
        <Mark size={49} />
        {error ? (
          <>
            <T>{error}</T>
            <Btn title="Try again" on={sync} />
            {client.logout && <Btn title="Sign out" on={client.logout} />}
          </>
        ) : (
          <ActivityIndicator color={orange} />
        )}
      </View>
    );
  const receipt = b.rides.find((r) => r.id === selected);
  const recent = b.rides
    .filter((r) => r.customer === me.id)
    .flatMap((r) => [r.to, r.from])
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
      p.ride && p.state === "pending" && (rider ? p.user : p.payer) === me.id,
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
  function route(f: "from" | "to" = "to") {
    choose(f);
    query("");
    setQuote(undefined);
    open("route");
  }
  function back() {
    open(
      ["name", "apply", "logout", "delete"].includes(page)
        ? "account"
        : page === "report" && receipt && !trip
          ? "receipt"
          : "home",
    );
  }
  function locate() {
    run(async () => {
      if (demo) {
        origin(places[0]);
        setQuote(undefined);
      } else await gps(true);
      choose("to");
      query("");
    });
  }
  function online() {
    run(async () => {
      const pos = me!.online ? null : demo ? me!.pos : await client.locate!();
      await ask({ op: "online", online: !me!.online, pos });
    });
  }
  function switchTo(value: boolean) {
    if (value === rider) return back();
    run(async () => {
      if (me!.online) await ask({ op: "online", online: false });
      mode(value);
      back();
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
    });
    open("apply");
  }
  const join = !me.approved && (
    <Item
      icon={Navigation}
      title="Become a rider"
      sub={me.applied ? "Application sent" : "Earn with your bike, auto or cab"}
      on={apply}
    />
  );
  function maps(p: Point) {
    Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`,
    ).catch(() => err("Unable to open Maps"));
  }
  function report(r: Ride) {
    show(r.id);
    open("report");
  }
  function rows(a?: Point, z?: Point) {
    return (
      <View style={{ gap: 9 }}>
        {[a, z].map((p, i) => (
          <Row key={i}>
            <View
              style={[
                s.tiny,
                {
                  backgroundColor: i ? orange : green,
                  borderRadius: i ? 2 : 10,
                },
              ]}
            />
            <T style={s.fill} lines={2} b={700}>
              {p?.label || "Choose location"}
            </T>
          </Row>
        ))}
      </View>
    );
  }
  function share(r: Ride) {
    run(async () => {
      let msg = `Follow this Rydkro ride from ${r.from.label} to ${r.to.label} with ${r.driver?.name}, ${r.driver?.plate}.`;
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
  function onTrip(r: Ride) {
    const offer = ["searching", "offered"].includes(r.status),
      confirming = r.status === "confirming",
      arrived = r.status === "arrived",
      started = r.status === "started";
    const heading = confirming
      ? isDriver
        ? "Awaiting confirmation"
        : "Confirm your fare"
      : offer
        ? isDriver
          ? "New ride request"
          : "Finding your rider"
        : started
          ? "On the way"
          : arrived
            ? isDriver
              ? "Verify trip PIN"
              : "Your rider is here"
            : isDriver
              ? "Head to pickup"
              : "Rider on the way";
    return (
      <View style={s.section}>
        <Row style={s.spread}>
          <T n={21} b={800}>
            {heading}
          </T>
          {offer || confirming ? (
            <View style={s.pill}>
              <T b={800}>{Math.max(0, r.expires - tick)}s</T>
            </View>
          ) : (
            <Row g={8}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share trip"
                onPress={() => share(r)}
                style={s.tile}
              >
                <Share2 size={18} color={ink} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Safety and support"
                onPress={() => report(r)}
                style={s.tile}
              >
                <ShieldCheck size={20} color={ink} />
              </Pressable>
            </Row>
          )}
        </Row>
        {r.away && (
          <T b={700}>
            {r.away.km} km {isDriver ? "to pickup" : "away"} · about{" "}
            {r.away.min} min
          </T>
        )}
        <Row style={s.spread}>
          <View style={s.fill}>{rows(r.from, r.to)}</View>
          <View style={{ alignItems: "flex-end" }}>
            <T n={24} b={800}>
              ₹{r.fare.amount}
            </T>
            <T n={12} c={muted}>
              {km(r.fare)} · {mins(r.fare)}
            </T>
          </View>
        </Row>
        {offer && isDriver && (
          <View
            style={{
              height: 5,
              borderRadius: 8,
              backgroundColor: border,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                backgroundColor: tick + 5 >= r.expires ? red : green,
                height: 5,
                width: (Math.max(0, Math.min(20, r.expires - tick)) * 5 +
                  "%") as any,
              }}
            />
          </View>
        )}
        <T c={muted} n={12}>
          {r.fare.zone} · {billing(r.fare)} · Fixed fare
        </T>
        {confirming && (
          <>
            <View style={[s.card, s.picked]}>
              <T b={800}>
                {isDriver
                  ? "Wait for the customer to confirm"
                  : r.driver?.name + " accepted · ₹" + r.fare.amount}
              </T>
              {!isDriver && <Stars of={r.driver?.rating} />}
              <T n={13} c={muted}>
                The zone fare stays fixed. Payment is due after the ride.
              </T>
            </View>
            {!isDriver && (
              <Btn
                title={"Confirm ₹" + r.fare.amount}
                disabled={tick >= r.expires}
                arrow
                on={() => act("confirm", { amount: r.fare.amount })}
              />
            )}
          </>
        )}
        {!offer && !confirming && (
          <>
            <View style={s.line} />
            <Row>
              <View style={s.tile}>
                {demo ? (
                  <Avatar id={isDriver ? r.customer : r.rider} />
                ) : (
                  <UserRound color={ink} size={21} />
                )}
              </View>
              <View style={s.fill}>
                <T n={16} b={800}>
                  {isDriver ? r.passenger : r.driver?.name}
                </T>
                <T c={muted} n={12}>
                  {isDriver ? "Passenger" : r.driver?.plate}
                </T>
                {!isDriver && <Stars of={r.driver?.rating} />}
              </View>
              {(
                [
                  ["Message", MessageCircle, "sms:"],
                  ["Call", Phone, "tel:"],
                ] as const
              ).map(([label, Icon, how]) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  style={s.tile}
                  onPress={() =>
                    phone(isDriver ? r.passengerPhone : r.driverPhone, how)
                  }
                >
                  <Icon size={18} color={ink} />
                </Pressable>
              ))}
            </Row>
          </>
        )}
        {!isDriver && r.pin && (
          <Row
            style={{
              backgroundColor: saffron,
              padding: 13,
              borderRadius: 17,
            }}
          >
            <View style={s.fill}>
              <T b={800} c="white">
                Trip PIN
              </T>
              <T n={13} b={700} c="white">
                Share only at pickup
              </T>
            </View>
            <T b={800} n={25} c="white" style={{ letterSpacing: 5 }}>
              {r.pin}
            </T>
          </Row>
        )}
        {!isDriver && !confirming && (
          <T c={muted} n={13}>
            {offer
              ? "Searching within " +
                (r.radius < 1 ? r.radius * 1000 + " m" : r.radius + " km") +
                (r.invited
                  ? " · " + r.invited + " invited"
                  : " · expanding to 5 km")
              : "Pay in cash or online after the ride."}
          </T>
        )}
        {isDriver && arrived && (
          <Field
            placeholder="Enter passenger’s 4-digit PIN"
            value={text}
            onChangeText={input}
            keyboardType="number-pad"
            maxLength={4}
          />
        )}
        {isDriver && !confirming && !offer && !arrived && (
          <Btn
            soft
            small
            title={
              started ? "Directions to destination" : "Directions to pickup"
            }
            on={() => maps(started ? r.to : r.from)}
          />
        )}
        {isDriver && !confirming && (
          <Btn
            title={
              offer
                ? "Accept ride"
                : started
                  ? "Complete ride"
                  : arrived
                    ? "Start ride"
                    : "I’ve arrived"
            }
            arrow
            disabled={offer && tick >= r.expires}
            on={() =>
              arrived && text.length !== 4
                ? err("Ask your passenger for the 4-digit PIN")
                : started && !demo
                  ? open("finish")
                  : act(
                      offer
                        ? "accept"
                        : started
                          ? "finish"
                          : arrived
                            ? "start"
                            : "arrive",
                      { pin: text },
                    )
            }
          />
        )}
        {!started && (
          <Btn
            title={offer && isDriver ? "Reject" : "Cancel ride"}
            disabled={offer && isDriver && tick >= r.expires}
            small
            soft
            danger
            on={() =>
              offer && isDriver
                ? act("reject")
                : confirming
                  ? act("cancel", { reason: "Declined final fare" })
                  : open("cancel")
            }
          />
        )}
      </View>
    );
  }
  function homeRider() {
    return (
      <View style={s.section}>
        <Row style={s.spread}>
          <View style={s.fill}>
            <T n={23} b={800}>
              {me!.online ? "You’re online" : "You’re offline"}
            </T>
            <T n={12} c={muted}>
              {me!.online
                ? "Looking for nearby rides"
                : "Go online to receive requests"}
            </T>
          </View>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Rider availability"
            accessibilityState={{ checked: me!.online }}
            onPress={() => (!paid ? open("pass") : online())}
            style={{
              backgroundColor: me!.online ? saffron : border,
              width: 62,
              height: 36,
              borderRadius: 28,
              padding: 4,
              alignItems: me!.online ? "flex-end" : "flex-start",
            }}
          >
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 25,
                backgroundColor: "white",
              }}
            />
          </Pressable>
        </Row>
        {due && (
          <Item
            icon={Wallet}
            title={`₹${due.amount} not paid yet`}
            sub="Got it in cash? Confirm it, so your passenger can ride again."
            on={showDue}
          />
        )}
        <View
          style={{
            backgroundColor: saffron,
            borderRadius: 23,
            overflow: "hidden",
            padding: 18,
            gap: 6,
          }}
        >
          <View style={{ position: "absolute", right: 0, bottom: 0 }}>
            <RoadArt />
          </View>
          <Row g={7}>
            <Wallet color="white" size={16} />
            <T n={14} b={700} c="white">
              Today’s earnings
            </T>
          </Row>
          <T n={34} b={800} c="white">
            ₹{earnings}
          </T>
          <T n={13} b={700} c="white">
            {today.length} {today.length === 1 ? "trip" : "trips"} · 0%
            commission
          </T>
        </View>
        <Row>
          {[
            {
              icon: Ticket,
              label: "Rider pass",
              v: paid
                ? Math.ceil((me!.until - tick) / 86400) + " days left"
                : "Activate",
              p: "pass",
            },
          ].map((a) => (
            <Pressable
              key={a.p}
              onPress={() => open(a.p as Page)}
              style={[
                s.fill,
                {
                  padding: 13,
                  borderRadius: 18,
                  backgroundColor: "white",
                  borderWidth: 1,
                  borderColor: border,
                  gap: 5,
                },
              ]}
            >
              <Row g={6}>
                <a.icon size={15} color={muted} />
                <T n={12} c={muted}>
                  {a.label}
                </T>
              </Row>
              <Row style={s.spread}>
                <T n={15} b={800}>
                  {a.v}
                </T>
                <ChevronRight size={15} color={ink} />
              </Row>
            </Pressable>
          ))}
        </Row>
      </View>
    );
  }
  function homeCustomer() {
    if (due)
      return (
        <View style={s.section}>
          <T n={22} b={800}>
            Previous payment due
          </T>
          <T c={muted}>
            Pay ₹{due.amount} to request your next ride. Paid in cash? Your
            rider confirms it. If they forget, report a problem on the ride.
          </T>
          <Btn title="View ride" arrow on={showDue} />
        </View>
      );
    if (!b!.settings.bookings)
      return (
        <View style={s.section}>
          <T n={22} b={800}>
            Bookings are paused
          </T>
          <Btn title="Refresh" soft on={sync} />
        </View>
      );
    return (
      <View style={s.section}>
        {fare && quote ? (
          <>
            <Row style={s.spread}>
              <View style={s.fill}>
                <T n={22} b={800}>
                  Choose a ride
                </T>
                <T n={12} c={muted} lines={1}>
                  {fare.zone} · Fixed fares
                </T>
              </View>
              <Pressable onPress={() => route()}>
                <Row g={5} style={s.pill}>
                  <T b={700} n={12}>
                    {km(fare)} · {mins(fare)}
                  </T>
                  <SlidersHorizontal size={14} color={ink} />
                </Row>
              </Pressable>
            </Row>
            <View style={{ gap: 6 }}>
              {quote.options.map((f) => {
                const yes = f.vehicle === kind;
                return (
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityState={{ checked: yes }}
                    key={f.vehicle}
                    onPress={() => select(f.vehicle)}
                    style={{
                      paddingVertical: 9,
                      paddingHorizontal: 11,
                      borderRadius: 19,
                      backgroundColor: "white",
                      borderWidth: 2,
                      borderColor: yes ? saffron : border,
                    }}
                  >
                    <Row g={9}>
                      <Vehicle kind={f.vehicle} w={65} />
                      <View style={s.fill}>
                        <Row g={6}>
                          <T b={800} n={16}>
                            {f.vehicle}
                          </T>
                          {yes && (
                            <View
                              style={{
                                backgroundColor: saffron,
                                borderRadius: 15,
                                padding: 2,
                              }}
                            >
                              <Check color="white" size={13} />
                            </View>
                          )}
                        </Row>
                        <T n={12} c={muted}>
                          {f.eta} min away ·{" "}
                          {f.vehicle === "Bike"
                            ? 1
                            : f.vehicle === "Auto"
                              ? 3
                              : 4}{" "}
                          seat{f.vehicle !== "Bike" ? "s" : ""}
                        </T>
                      </View>
                      <T b={800} n={19}>
                        ₹{f.amount}
                      </T>
                    </Row>
                  </Pressable>
                );
              })}
            </View>
            <Row style={s.spread}>
              <Row g={7}>
                <Banknote color={green} size={19} />
                <T n={13} b={700}>
                  Cash or online · after ride
                </T>
              </Row>
              <Pressable
                accessibilityLabel="Change fare type"
                onPress={pricing}
                style={s.pill}
              >
                <Row g={4}>
                  <T n={12} b={700}>
                    {billing(fare)}
                  </T>
                  <ChevronDown size={15} color={ink} />
                </Row>
              </Pressable>
            </Row>
            <Btn
              arrow
              title={tick >= quote.expires ? "Refresh fare" : "Book " + kind}
              on={() =>
                tick >= quote.expires ? run(() => calculate()) : run(book)
              }
            />
          </>
        ) : (
          <>
            <T n={25} b={800}>
              Where to?
            </T>
            <Item
              icon={LocateFixed}
              title={pick?.label || "Choose pickup"}
              sub="Pickup"
              on={() => route("from")}
            />
            <Item
              icon={MapPin}
              title={drop?.label || "Choose destination"}
              sub="Drop-off"
              on={() => route()}
            />
            <Btn
              arrow
              title="See rides"
              on={() =>
                pick && drop
                  ? run(() => calculate())
                  : route(pick ? "to" : "from")
              }
            />
          </>
        )}
      </View>
    );
  }

  const tx = b.payments.find((p) => p.ride === selected),
    pass = b.payments.find(
      (p) =>
        !p.ride && !p.paid && p.state === "pending" && b.now - p.created < 1800,
    );
  function pay(id?: string) {
    run(async () => {
      let p = await ask({ op: id ? "fare" : "pass", id });
      if (demo) {
        await ask({ op: "simulate", id: p.id });
      } else await Linking.openURL(p.url);
    });
  }
  function verify(id: string) {
    run(async () => {
      const v = await ask({ op: "verify", id });
      if (!v.paid) err("Payment pending. Check again after checkout.");
    });
  }
  const titles = {
    home: "",
    trips: "Your trips",
    account: "Account",
    pass: "Rider pass",
    pricing: "Fare type",
    route: "Plan a ride",
    receipt: "Ride details",
    report: "Trip support",
    finish: "End this ride?",
    cancel: "Cancel ride?",
    mode: "Choose mode",
    money: "Transactions",
    inbox: "Notifications",
    name: "Your name",
    apply: "Become a rider",
    logout: "Sign out",
    delete: "Delete account",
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
  function pages() {
    switch (page) {
      case "logout":
        return (
          <>
            <View style={{ marginHorizontal: -20 }}>
              <Scene mode={leaving ? "set" : "park"} height={300} />
            </View>
            <View style={{ gap: 6, paddingVertical: 14 }}>
              <T n={30} b={800}>
                {leaving
                  ? "Ride safe, " + me!.name.split(" ")[0]
                  : "Done for today?"}
              </T>
              <T n={16} c={muted}>
                {me!.online
                  ? "Signing out also takes you offline, so you won’t get ride requests."
                  : "Sign in again any time. Your trips and payments stay saved."}
              </T>
            </View>
            {!leaving && (
              <>
                <Btn title="Sign out" arrow on={signOut} />
                <Btn title="Stay signed in" soft on={back} />
              </>
            )}
          </>
        );
      case "delete":
        return (
          <>
            <T n={26} b={800}>
              This can’t be undone
            </T>
            <T n={16}>
              Your name, number and messages are erased now, along with the
              places of trips you booked.
              {me!.approved &&
                " You stop being a rider and any days left on your pass end."}
            </T>
            <T n={16}>
              Trip times, fares and payment references stay without your name,
              for accounts and tax.
            </T>
            <Btn title="Delete my account" danger on={() => act("delete")} />
            <Btn title="Keep my account" soft on={back} />
          </>
        );
      case "mode":
        return (
          <>
            <Item
              icon={UserRound}
              title="Customer"
              sub={
                me!.online ? "Switching will take you offline" : "Find a ride"
              }
              on={() => switchTo(false)}
            />
            {me!.approved ? (
              <Item
                icon={Navigation}
                title="Rider"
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
            <T c={muted}>The other person on your trip sees it.</T>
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
              disabled={!text.trim()}
              on={() => act("name", { name: text }, back)}
            />
          </>
        );
      case "apply":
        return (
          <>
            <T c={muted}>
              {me!.applied
                ? `Sent on ${date(me!.applied)}. We check your papers and then send you a notification. You can still correct it here.`
                : "We check your papers before you can go online. You keep the full fare of every ride."}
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
                    papers.vehicle === k && s.picked,
                  ]}
                >
                  <Vehicle kind={k} w={65} />
                  <T b={800}>{k}</T>
                </Pressable>
              ))}
            </Row>
            <Field
              accessibilityLabel="Vehicle number"
              placeholder="Vehicle number, HR 20 AB 1234"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={20}
              value={papers.plate}
              onChangeText={(plate) => fill({ ...papers, plate })}
            />
            <Field
              accessibilityLabel="Driving licence number"
              placeholder="Driving licence number"
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={25}
              value={papers.licence}
              onChangeText={(licence) => fill({ ...papers, licence })}
            />
            <Btn
              title={me!.applied ? "Send again" : "Send application"}
              arrow
              disabled={!papers.plate.trim() || !papers.licence.trim()}
              on={() => act("apply", papers, back)}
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
                    const token = me!.alerts ? "" : await client.enable!();
                    await ask({ op: "push", token });
                  })
                }
              />
            )}
            {me!.inbox.some((n) => !n.read) && (
              <Btn title="Mark all as read" small soft on={() => act("read")} />
            )}
            {me!.inbox.length === 0 && (
              <T c={muted}>
                Ride updates, payments and important notices will appear here.
              </T>
            )}
            {me!.inbox.map((n, i) => (
              <View key={i} style={[s.card, !n.read && s.picked]}>
                <T b={800} n={16}>
                  {n.title}
                </T>
                <T>{n.body}</T>
                <T n={12} c={muted}>
                  {date(n.at)} · {clock(n.at)} IST
                </T>
              </View>
            ))}
          </>
        );
      case "account":
        return (
          <>
            <Row>
              {demo ? <Avatar id={me!.id} size={48} /> : <Mark size={48} />}
              <View style={s.fill}>
                <T n={20} b={800}>
                  {me!.name}
                </T>
                <T c={muted}>{demo ? "Demo account" : "+91 " + me!.phone}</T>
                <Stars of={me!.rating} />
              </View>
              {!me!.approved && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Change name"
                  style={s.pill}
                  onPress={() => {
                    open("name");
                    input(me!.name);
                  }}
                >
                  <T n={12} b={700}>
                    Edit
                  </T>
                </Pressable>
              )}
            </Row>
            <Item
              icon={Bell}
              title="Notifications"
              sub={me!.inbox.filter((n) => !n.read).length + " unread"}
              on={() => open("inbox")}
            />
            <Item
              icon={ArrowUpDown}
              title="Switch mode"
              sub={rider ? "Rider" : "Customer"}
              on={() => open("mode")}
            />
            {join}
            {me!.approved && (
              <>
                <Item
                  icon={Ticket}
                  title="Rider pass"
                  sub={
                    paid
                      ? "Active until " +
                        date(me!.until) +
                        " · " +
                        clock(me!.until) +
                        " IST"
                      : "Inactive"
                  }
                  on={() => open("pass")}
                />
              </>
            )}
            <Item
              icon={Wallet}
              title="Transactions"
              sub="Fares, passes and settlements"
              on={() => open("money")}
            />
            <Item icon={RefreshCw} title="Refresh account" on={sync} />
            {client.support && (
              <Item
                icon={MessageCircle}
                title="Help"
                sub={client.support}
                on={() =>
                  Linking.openURL("mailto:" + client.support).catch(() =>
                    err("Write to " + client.support),
                  )
                }
              />
            )}
            {client.site && (
              <Item
                icon={ShieldCheck}
                title="Privacy policy"
                on={() => Linking.openURL(client.site + "/privacy")}
              />
            )}
            {client.logout && (
              <>
                <Item
                  icon={Trash}
                  title="Delete account"
                  on={() => open("delete")}
                />
                <Btn title="Sign out" on={() => open("logout")} />
              </>
            )}
          </>
        );
      case "pass":
        return (
          <>
            <View style={[s.card, { backgroundColor: saffron }]}>
              <Ticket color="white" size={27} />
              <T n={23} b={800} c="white">
                {paid
                  ? me!.trial_end > b!.now
                    ? "Free trial"
                    : "Active pass"
                  : "Pass required"}
              </T>
              <T b={700} c="white">
                {paid
                  ? "Valid until " +
                    date(me!.until) +
                    " · " +
                    clock(me!.until) +
                    " IST"
                  : "Activate your pass to go online."}
              </T>
            </View>
            <T n={24} b={800}>
              ₹{pass?.amount ?? b!.price} for {pass?.days ?? b!.days} days
            </T>
            <T c={muted}>
              Keep the full ride fare. Your pass is prepaid and doesn’t
              auto-renew. Renewing adds time to your balance.
            </T>
            <Btn
              title={
                (demo ? "Simulate " : "") + (paid ? "renewal" : "activation")
              }
              on={() => pay()}
              arrow
            />
            {pass && !demo && (
              <Btn title="Check payment" soft on={() => verify(pass.id)} />
            )}
          </>
        );
      case "pricing":
        return (
          <>
            <T n={16} b={800}>
              {quote?.options[0]?.zone}
            </T>
            <T c={muted}>
              Select one way to pay for this route. You’ll see the total before
              booking.
            </T>
            {(["km", "hour", "day"] as Unit[]).map((u, i) => (
              <Pressable
                key={u}
                onPress={() => {
                  setUnit(u);
                  setUnits(1);
                }}
                style={[s.card, unit === u && s.picked]}
              >
                <Row style={s.spread}>
                  <T b={800}>{["Distance", "Hourly", "Daily"][i]}</T>
                  {u === unit && <Check size={18} color={ink} />}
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
                  await calculate(pick, drop, unit, units);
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
              Ending early keeps the agreed fare. Confirm the stop with your
              passenger, then collect cash or let them pay online.
            </T>
            <Field
              value={text}
              onChangeText={input}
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
      case "route":
        return (
          <>
            <View style={s.card}>
              {(["from", "to"] as const).map((k) => (
                <Pressable
                  key={k}
                  onPress={() => {
                    choose(k);
                    query("");
                  }}
                >
                  <Row style={{ paddingVertical: 6 }}>
                    <View
                      style={[
                        s.tiny,
                        { backgroundColor: k === "from" ? green : orange },
                      ]}
                    />
                    <T
                      b={800}
                      style={s.fill}
                      lines={1}
                      c={focus === k ? ink : muted}
                    >
                      {(k === "from" ? pick : drop)?.label ||
                        (k === "from" ? "Pickup" : "Destination")}
                    </T>
                    <T n={12} c={muted}>
                      {k === "from" ? "Pickup" : "Drop"}
                    </T>
                  </Row>
                </Pressable>
              ))}
            </View>
            <Btn
              title="See rides"
              arrow
              on={() =>
                run(async () => {
                  await calculate();
                  back();
                })
              }
            />
            <Field
              placeholder={
                focus === "from" ? "Search pickup" : "Search destination"
              }
              value={q}
              onChangeText={query}
            />
            {focus === "from" && (
              <Item
                title="Use current location"
                icon={LocateFixed}
                on={locate}
              />
            )}
            {(demo || q.trim() ? results : recent).map((p, i) => (
              <Item
                key={i}
                title={p.label}
                icon={q.trim() ? MapPin : History}
                sub={p.address}
                on={() => {
                  if (focus === "from") {
                    origin(p);
                    choose("to");
                  } else end(p);
                  query("");
                  err("");
                }}
              />
            ))}
            {!demo && (
              <T n={12} c={muted}>
                Google Maps
              </T>
            )}
          </>
        );
      case "trips":
        return (
          <>
            {b!.rides.length === 0 && (
              <T c={muted}>Completed and cancelled trips will appear here.</T>
            )}
            {b!.rides.map((r) => (
              <Item
                key={r.id}
                icon={Route}
                title={r.to.label + " · ₹" + r.fare.amount}
                sub={date(r.created) + " · " + r.status}
                on={() => {
                  show(r.id);
                  open("receipt");
                }}
              />
            ))}
          </>
        );
      case "money":
        return (
          <>
            {rider && (
              <Row>
                {(
                  [
                    ["Today", earnings],
                    ["7 days", earned(7)],
                    ["30 days", earned(30)],
                  ] as const
                ).map(([label, sum]) => (
                  <View
                    key={label}
                    style={[s.card, s.fill, { backgroundColor: saffron }]}
                  >
                    <T n={13} b={700} c="white">
                      {label}
                    </T>
                    <T n={20} b={800} c="white" lines={1}>
                      ₹{sum}
                    </T>
                  </View>
                ))}
              </Row>
            )}
            {!b!.payments.length && (
              <T c={muted}>Your first transaction will appear here.</T>
            )}
            {b!.payments.map((p) => (
              <View key={p.id} style={s.card}>
                <Row style={s.spread}>
                  <T b={800}>{p.ride ? "Ride fare" : "Rider pass"}</T>
                  <T n={18} b={800}>
                    ₹{p.amount}
                  </T>
                </Row>
                <T c={green}>
                  {p.state} · {date(p.created)}
                </T>
                <T n={12} c={muted}>
                  {p.utr ? "UTR " + p.utr : p.id}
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
                  !p.paid &&
                  !demo && (
                    <Btn
                      small
                      soft
                      title="Check payment"
                      on={() => verify(p.id)}
                    />
                  )
                )}
              </View>
            ))}
          </>
        );
      case "receipt":
        return receipt ? (
          <>
            <View style={s.card}>
              <Row style={s.spread}>
                <T b={800} n={20}>
                  {receipt.status === "completed"
                    ? "Trip complete"
                    : receipt.status === "unmatched"
                      ? "No rider accepted"
                      : "Trip cancelled"}
                </T>
                <Vehicle kind={receipt.fare.vehicle} />
              </Row>
              <T n={12} c={muted}>
                {date(receipt.created)} · {clock(receipt.created)} · #
                {receipt.id.slice(-6)}
              </T>
              {rows(receipt.from, receipt.to)}
              <View style={s.line} />
              <Row style={s.spread}>
                <T>
                  {billing(receipt.fare)} ·{" "}
                  {receipt.status === "completed" ? "Agreed fare" : "No charge"}
                </T>
                <T n={22} b={800}>
                  ₹{receipt.status === "completed" ? receipt.fare.amount : 0}
                </T>
              </Row>
              {!!receipt.reason && <T c={muted}>{receipt.reason}</T>}
              {tx && (
                <T c={green} b={700}>
                  {tx.state === "pending"
                    ? "Awaiting payment"
                    : tx.state === "cash"
                      ? "Paid in cash"
                      : tx.state === "settling"
                        ? "Cashfree · Paid · bank settlement pending"
                        : "Cashfree · " + tx.state}
                  {tx.utr ? " · " + tx.utr : ""}
                </T>
              )}
            </View>
            {tx?.state === "pending" && tx.payer === me!.id && (
              <>
                <Btn
                  arrow
                  title={
                    (demo ? "Simulate payment" : "Pay with Cashfree") +
                    " · ₹" +
                    tx.amount
                  }
                  on={() => pay(receipt.id)}
                />
                <T c={muted}>
                  Or pay your rider in cash. They confirm it on their phone.
                </T>
              </>
            )}
            {tx?.state === "pending" && tx.user === me!.id && (
              <>
                <Btn
                  title={`I received ₹${tx.amount} in cash`}
                  on={() => act("cash", { id: receipt.id })}
                />
                <T c={muted}>
                  Also tap it if they paid to your own UPI. A payment in the app
                  shows up here by itself.
                </T>
              </>
            )}
            {tx && !demo && !tx.utr && tx.state !== "cash" && (
              <Btn title="Check status" soft on={() => verify(tx.id)} />
            )}
            {receipt.status === "completed" && receipt.customer === me!.id && (
              <>
                <T b={700}>Rate your ride</T>
                <Row>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Pressable
                      key={n}
                      accessibilityRole="button"
                      accessibilityLabel={`Rate ${n} of 5`}
                      disabled={!!receipt.rating}
                      style={s.tile}
                      onPress={() =>
                        act("review", { id: receipt.id, rating: n })
                      }
                    >
                      <Star
                        size={22}
                        color={receipt.rating >= n ? saffron : border}
                      />
                    </Pressable>
                  ))}
                </Row>
              </>
            )}
            {!rider &&
              receipt.customer === me!.id &&
              tx?.state !== "pending" &&
              !!receipt.from.lat && (
                <Btn
                  title={
                    receipt.status === "completed" ? "Book again" : "Try again"
                  }
                  soft
                  on={() => {
                    const { from, to, fare } = receipt;
                    origin(from);
                    end(to);
                    run(async () => {
                      await calculate(
                        from,
                        to,
                        fare.unit || "km",
                        fare.units || 1,
                      );
                      back();
                    });
                  }}
                />
              )}
            <Btn title="Done" on={back} arrow soft={tx?.state === "pending"} />
            <Btn
              title={
                receipt.issue && !receipt.resolved
                  ? "Support request open"
                  : "Report a problem"
              }
              soft
              disabled={!!receipt.issue && !receipt.resolved}
              on={() => report(receipt)}
            />
          </>
        ) : (
          <T>Trip unavailable</T>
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
            {page === "cancel" &&
              (isDriver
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
                  ]
              ).map((why) => (
                <Pressable
                  key={why}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: text === why }}
                  onPress={() => input(why)}
                  style={[
                    s.card,
                    { paddingVertical: 13 },
                    text === why && s.picked,
                  ]}
                >
                  <T b={700}>{why}</T>
                </Pressable>
              ))}
            <Field
              value={text}
              onChangeText={input}
              placeholder={
                page === "cancel" ? "Another reason" : "What happened?"
              }
              maxLength={200}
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
  return (
    <Avoid>
      <View style={{ flex: 1, paddingBottom: bottom }}>
        {page === "home" ? (
          <>
            <View
              style={{
                flex: 1,
                minHeight: 100,
                backgroundColor: "white",
                overflow: "hidden",
              }}
            >
              <Map
                demo={demo}
                reset={reset}
                rider={rider}
                from={trip?.from || (!rider ? pick : undefined)}
                to={trip?.to || (!rider ? drop : undefined)}
                nearby={trip ? [] : near?.nearby || []}
                driver={
                  trip?.position || (rider && me.seen ? me.pos : undefined)
                }
                line={trip?.fare.route.line || fare?.route.line}
                pick={
                  !trip && !rider
                    ? (p) => {
                        end(p);
                        setQuote(undefined);
                      }
                    : undefined
                }
              />
              <Row
                style={{
                  ...s.spread,
                  position: "absolute",
                  top: top + 12,
                  left: 15,
                  right: 15,
                }}
              >
                <Pressable
                  style={s.glass}
                  onPress={() => (trip ? report(trip) : open("mode"))}
                >
                  <Row g={7}>
                    {trip ? (
                      <ShieldCheck color={green} size={17} />
                    ) : (
                      <Mark size={24} />
                    )}
                    <T n={14} b={800}>
                      {trip ? "Safety" : rider ? "Rider" : "Customer"}
                    </T>
                    {!trip && <ChevronDown size={15} color={ink} />}
                  </Row>
                </Pressable>
                {!rider && !trip ? (
                  <Pressable
                    onPress={() => (pick ? refreshNear(pick) : locate())}
                    style={s.glass}
                  >
                    <Row g={6}>
                      <View style={[s.tiny, { backgroundColor: green }]} />
                      <T b={800} n={12}>
                        {near?.unserved
                          ? "Outside zone"
                          : near
                            ? near.count + " nearby · 5 km"
                            : "Find riders"}
                      </T>
                    </Row>
                  </Pressable>
                ) : trip &&
                  ["offered", "searching", "confirming"].includes(
                    trip.status,
                  ) ? (
                  <View style={s.glass}>
                    <T n={13} b={800}>
                      {trip.status === "confirming"
                        ? "Fare review"
                        : trip.radius < 1
                          ? trip.radius * 1000 + " m radius"
                          : trip.radius + " km radius"}
                    </T>
                  </View>
                ) : (
                  <Pressable
                    style={s.glass}
                    onPress={() =>
                      trip
                        ? maps(
                            isDriver && trip.status !== "started"
                              ? trip.from
                              : trip.to,
                          )
                        : open("money")
                    }
                  >
                    <Row g={6}>
                      {trip ? (
                        <Navigation color={ink} size={16} />
                      ) : (
                        <Wallet size={16} color={ink} />
                      )}
                      <T n={13} b={800}>
                        {trip ? "Directions" : "₹" + earnings}
                      </T>
                    </Row>
                  </Pressable>
                )}
              </Row>
              {!trip && (
                <Pressable
                  accessibilityLabel="Notifications"
                  style={[
                    s.glass,
                    {
                      position: "absolute",
                      bottom: 41,
                      left: 15,
                      width: 43,
                      paddingHorizontal: 0,
                    },
                  ]}
                  onPress={() => open("inbox")}
                >
                  <Bell size={18} color={ink} />
                  {me.inbox.some((n) => !n.read) && (
                    <View
                      style={[
                        s.tiny,
                        {
                          backgroundColor: orange,
                          position: "absolute",
                          top: 7,
                          right: 9,
                        },
                      ]}
                    />
                  )}
                </Pressable>
              )}
              {!trip && !rider && (
                <Pressable
                  style={[
                    s.glass,
                    {
                      position: "absolute",
                      right: 15,
                      bottom: 41,
                      paddingHorizontal: 13,
                    },
                  ]}
                  onPress={() => route("to")}
                >
                  <Row g={6}>
                    <MapPinned size={16} color={ink} />
                    <T b={800} n={12}>
                      Edit route
                    </T>
                  </Row>
                </Pressable>
              )}
            </View>
            <View style={[s.sheet, { maxHeight: trip ? "76%" : "63%" }]}>
              <View style={s.handle} />
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {trip ? onTrip(trip) : rider ? homeRider() : homeCustomer()}
              </ScrollView>
            </View>
            {!trip && (
              <Row
                style={{
                  ...s.glass,
                  borderRadius: 26,
                  marginHorizontal: 14,
                  marginVertical: 8,
                  paddingHorizontal: 4,
                  paddingVertical: 5,
                }}
                g={0}
              >
                {(
                  [
                    { p: "home", l: "Home", icon: House },
                    { p: "trips", l: "Trips", icon: History },
                    { p: "money", l: "Payments", icon: Wallet },
                    { p: "account", l: "Account", icon: CircleUserRound },
                  ] as const
                ).map((a) => (
                  <Pressable
                    key={a.p}
                    style={[s.fill, s.center, { minHeight: 44, gap: 3 }]}
                    onPress={() => (a.p === "home" ? sync() : open(a.p))}
                  >
                    <View
                      style={[
                        s.tab,
                        a.p === "home" && { backgroundColor: saffron },
                      ]}
                    >
                      <a.icon
                        size={20}
                        color={a.p === "home" ? "white" : ink}
                      />
                    </View>
                    <T n={11} b={800}>
                      {a.l}
                    </T>
                  </Pressable>
                ))}
              </Row>
            )}
          </>
        ) : (
          <>
            <Row style={{ padding: 18, paddingTop: top + 14 }}>
              <Pressable
                accessibilityLabel="Back"
                onPress={back}
                style={s.tile}
              >
                <ArrowLeft color={ink} size={21} />
              </Pressable>
              <T b={800} n={22}>
                {titles[page]}
              </T>
            </Row>
            <ScrollView
              contentContainerStyle={s.pad}
              keyboardShouldPersistTaps="handled"
            >
              <Rise key={page} style={{ gap: 14 }}>
                {pages()}
              </Rise>
            </ScrollView>
          </>
        )}
        {!!banner && (
          <Pressable
            onPress={() => {
              if (error) err("");
              else dismiss(b.settings.message);
            }}
            style={{
              position: "absolute",
              top: top + 65,
              left: 14,
              right: 14,
              backgroundColor: error ? red : saffron,
              padding: 13,
              borderRadius: 17,
              boxShadow: "0 5px 16px #00000024",
            }}
          >
            <Row>
              <T n={14} b={700} style={s.fill} c="white">
                {banner}
              </T>
              <X size={14} color="white" />
            </Row>
          </Pressable>
        )}
        {busy && (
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
              <ActivityIndicator color={orange} />
            </Rise>
          </View>
        )}
      </View>
    </Avoid>
  );
}
