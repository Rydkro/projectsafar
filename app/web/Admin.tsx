import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Bell,
  Chart,
  Check,
  ChevronRight,
  MapPinned,
  RefreshCw,
  Route,
  Scooter,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
  X,
} from "../src/Icons";
import Zones from "./Zones";
import Metrics from "./Metrics";
import Live from "./Live";
import Avatar from "../src/Avatar";
import React, { useEffect, useRef, useState } from "react";
import {
  Board,
  Payment,
  User,
  Settings,
  Kind,
  Ask,
  date,
  clock,
  active,
  km,
  OFFLINE,
  SLOW,
} from "../src/data";
import { Vehicle, RoadArt } from "../src/Art";
const tabs = [
  ["Overview", Chart],
  ["Rides", Route],
  ["Riders", Users],
  ["Transactions", Wallet],
  ["Support", ShieldCheck],
  ["Settings", SlidersHorizontal],
  ["Notifications", Bell],
  ["Zones", MapPinned],
] as const;
const categories: Kind[] = ["Bike", "Auto", "Cab"];
function Tag({ v }: { v: string }) {
  return <span className={"tag " + v}>{v}</span>;
}
function Config({ b, save }: { b: Board; save: Ask }) {
  const [a, form] = useState({
    ...b.settings,
    price: b.price,
    days: b.days,
    radii: b.settings.steps.join(", "),
  });
  function num(
    k:
      | "price"
      | "days"
      | "pickup_speed"
      | "min_eta"
      | "trial"
      | "quote_ttl"
      | "confirm_seconds",
    label: string,
    lo: number,
    hi: number,
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          min={lo}
          max={hi}
          value={a[k]}
          required
          onChange={(e) => form({ ...a, [k]: +e.target.value })}
        />
      </label>
    );
  }
  return (
    <form
      className="config"
      onSubmit={(e) => {
        e.preventDefault();
        save({
          op: "settings",
          price: a.price,
          days: a.days,
          settings: { ...a, steps: a.radii.split(",").map(Number) },
        });
      }}
    >
      <section>
        <h2>Rider offers</h2>
        <p>
          New approvals get one trial. Riders with auto-pay keep the price they
          approved. A new price applies to everyone who starts later. Change it
          at a quiet time: riders who are just paying by hand see the new price
          at once.
        </p>
        <div className="fields">
          {num("trial", "Free trial · days", 0, 365)}
          {num("price", "Pass price · ₹", 1, 15000)}
          {num("days", "Pass length · days", 7, 365)}
        </div>
      </section>
      <section>
        <h2>Ride matching</h2>
        <p>
          Search starts at pickup and expands in stages. The final radius is 5
          km. Each rider has 20 seconds to respond.
        </p>
        <div className="fields">
          <label>
            Search radii · km
            <input
              required
              value={a.radii}
              onChange={(e) => form({ ...a, radii: e.target.value })}
            />
          </label>

          {num("quote_ttl", "Fare validity · seconds", 30, 600)}
          {num("confirm_seconds", "Customer confirmation · seconds", 15, 180)}
          {num("pickup_speed", "Estimated pickup speed · km/h", 1, 90)}
          {num("min_eta", "Minimum pickup ETA · min", 1, 30)}
        </div>
      </section>
      <section>
        <h2>Availability</h2>
        <p>Manage prices under Zones. Pausing stops new bookings.</p>
        <div className="fields">
          <label>
            Booking status
            <select
              value={a.bookings ? "open" : "paused"}
              onChange={(e) =>
                form({ ...a, bookings: e.target.value === "open" })
              }
            >
              <option value="open">Open</option>
              <option value="paused">Paused</option>
            </select>
          </label>
        </div>
        <div className="choices">
          {categories.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={a.vehicles.includes(k)}
                onChange={() =>
                  form({
                    ...a,
                    vehicles: a.vehicles.includes(k)
                      ? a.vehicles.filter((x) => x !== k)
                      : [...a.vehicles, k],
                  })
                }
              />
              {k}
            </label>
          ))}
        </div>
        <label>
          WhatsApp help number
          <input
            inputMode="numeric"
            pattern="[6-9]\d{9}"
            title="Ten digits, starting with 6, 7, 8 or 9"
            maxLength={10}
            value={a.help}
            placeholder="10 digits. Empty shows the support email"
            onChange={(e) => form({ ...a, help: e.target.value })}
          />
        </label>
        <label>
          Company UPI ID for rider passes
          <input
            inputMode="email"
            autoCapitalize="none"
            maxLength={131}
            value={a.upi}
            placeholder="name@bank. Empty means Cashfree auto-pay"
            onChange={(e) => form({ ...a, upi: e.target.value })}
          />
        </label>
        <label>
          Customer and rider notice
          <input
            maxLength={120}
            value={a.message}
            placeholder="Optional service announcement"
            onChange={(e) => form({ ...a, message: e.target.value })}
          />
        </label>
      </section>
      <div className="save">
        <button className="primary">
          <Check size={17} color="currentColor" />
          Save settings
        </button>
      </div>
    </form>
  );
}
function RiderForm({
  u,
  save,
  close,
  demo,
}: {
  u: User;
  save: Ask;
  close: () => void;
  demo: boolean;
}) {
  const [kind, set] = useState(u.vehicle || "Bike"),
    [plate, edit] = useState(u.plate),
    [reason, explain] = useState("");
  return (
    <form
      className="drawer"
      onSubmit={(e) => {
        e.preventDefault();
        save({
          op: "grant",
          id: u.id,
          approved: true,
          plate,
          vehicle: kind,
        });
      }}
    >
      <div className="row">
        <h2>{u.name}</h2>
        <button type="button" onClick={close} aria-label="Close">
          <X size={18} color="currentColor" />
        </button>
      </div>
      <p>
        {u.phone} ·{" "}
        {u.approved
          ? "Rider approved"
          : u.applied
            ? `Applied ${date(u.applied)}, ${clock(u.applied)} IST`
            : "Customer"}
      </p>
      {u.licence && (
        <p>
          Driving licence <b>{u.licence}</b>
        </p>
      )}
      <div className="choices">
        {categories.map((k) => (
          <button
            key={k}
            type="button"
            className={k === kind ? "selected" : ""}
            onClick={() => set(k)}
          >
            <Vehicle w={61} kind={k} />
            {k}
          </button>
        ))}
      </div>
      <label>
        Vehicle registration
        <input
          placeholder="HR 20 XX 1234"
          required
          maxLength={20}
          value={plate}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <p>
        UPI ID <b>{u.upi || "missing, only cash"}</b> · Auto-pay{" "}
        <b>{u.autopay ? "on" : "off"}</b>
      </p>
      <label className="verify">
        <input required type="checkbox" />I checked the licence, registration
        and insurance.
      </label>
      <button className="primary">
        {u.approved ? "Save rider" : "Approve rider"}
      </button>
      {u.approved && (
        <button
          className="danger"
          type="button"
          onClick={() => save({ op: "grant", id: u.id, approved: false })}
        >
          Suspend rider access and auto-pay
        </button>
      )}
      {u.applied > 0 && (
        <>
          <label>
            If you decline, tell them why
            <input
              maxLength={200}
              value={reason}
              placeholder="The licence number does not match"
              onChange={(e) => explain(e.target.value)}
            />
          </label>
          <button
            className="danger"
            type="button"
            disabled={!reason.trim()}
            onClick={() => save({ op: "decline", id: u.id, reason })}
          >
            Decline application
          </button>
        </>
      )}
    </form>
  );
}
function Broadcast({
  save,
  demo,
  waiting,
}: {
  save: Ask;
  demo: boolean;
  waiting: boolean;
}) {
  return (
    <form
      className="config"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget,
          data = new FormData(form);
        if (
          await save({
            op: "announce",
            title: data.get("title"),
            body: data.get("body"),
            audience: data.get("audience"),
          })
        )
          form.reset();
      }}
    >
      <section className="broadcast">
        <h2>New announcement</h2>
        <p>Goes to the selected inboxes and devices with push enabled.</p>
        <label>
          Audience
          <select name="audience">
            <option value="riders">Approved riders</option>
            <option value="customers">Customers without rider access</option>
            <option value="all">All accounts</option>
          </select>
        </label>
        <label>
          Title
          <input name="title" required maxLength={60} />
        </label>
        <label>
          Message
          <input name="body" required maxLength={120} />
        </label>
        <label className="verify">
          <input type="checkbox" required />I checked the audience and message.
        </label>
        <button className="primary" disabled={waiting}>
          {demo ? "Simulate announcement" : "Send now"}
        </button>
      </section>
    </form>
  );
}
/** Riders are rated by customers, and customers by riders */
const score = (u: User) => (u.approved ? u.rating : u.guestRating);
export default function Admin({ ask, demo }: { ask: Ask; demo: boolean }) {
  const [b, set] = useState<Board>(),
    [tab, choose] = useState(0),
    [needle, search] = useState(""),
    [msg, notice] = useState(""),
    [user, edit] = useState<User>(),
    [ride, detail] = useState(""),
    [filter, apply] = useState(""),
    [waiting, wait] = useState(false),
    [stale, late] = useState(false);
  const lost = useRef(""),
    known = useRef<{ version?: number; hour?: number }>({}),
    busy = useRef(false);
  async function sync() {
    if (busy.current) return;
    busy.current = true;
    try {
      const v = await ask({ op: "snapshot", ...known.current });
      if (v.unchanged) set((b) => b && { ...b, now: v.now });
      else {
        known.current = {
          version: v.version,
          hour: Math.floor((v.now + 19800) / 3600),
        };
        set(v);
      }
      late(false);
      const old = lost.current;
      lost.current = "";
      if (old) notice((m) => (m === old ? "" : m));
    } catch (e: any) {
      if (e.message === OFFLINE || e.message === SLOW) late(true);
      else {
        lost.current = e.message;
        notice(e.message);
      }
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    sync();
    const h = setInterval(() => document.hidden || sync(), demo ? 1500 : 4000);
    return () => clearInterval(h);
  }, []);
  useEffect(() => {
    if (
      msg === "Zone saved" ||
      msg === "Updated successfully" ||
      msg === "Settings saved"
    ) {
      const timer = setTimeout(() => notice(""), 2700);
      return () => clearTimeout(timer);
    }
  }, [msg]);
  function nav(i: number) {
    choose(i);
    search("");
    apply("");
    notice("");
    edit(undefined);
    detail("");
  }
  const save: Ask = async (v) => {
    wait(true);
    try {
      const reply = await ask(v);
      // A refresh that is already on its way may not have the change yet
      busy.current = false;
      await sync();
      edit(undefined);
      detail("");
      notice(
        v.op === "zone"
          ? "Zone saved"
          : v.op === "settings"
            ? "Settings saved"
            : reply?.paid === false
              ? "Not paid yet"
              : "Updated successfully",
      );
      return true;
    } catch (e: any) {
      notice(e.message);
    } finally {
      wait(false);
    }
  };
  if (!b)
    return msg || stale ? (
      <div className="loading">
        {msg || "No internet. We keep trying by ourselves."}
      </div>
    ) : (
      <main aria-busy="true" aria-label="Loading">
        <aside>
          {tabs.map(([t]) => (
            <i key={t} className="shimmer" style={{ height: 42 }} />
          ))}
        </aside>
        <article>
          <i className="shimmer" style={{ height: 48, width: "34%" }} />
          <div className="stats">
            {[0, 1, 2, 3].map((i) => (
              <i key={i} className="shimmer" style={{ height: 118 }} />
            ))}
          </div>
          <i className="shimmer" style={{ height: 320 }} />
        </article>
      </main>
    );
  const users = b.users,
    rides = b.rides,
    tx = b.payments,
    waitingFor: Record<number, number> = {
      2: users.filter((u) => u.applied).length,
      3: tx.filter((p) => p.claimed).length,
      4: rides.filter((r) => r.issue && !r.resolved).length,
    };
  const riderName = (id: string) =>
    users.find((x) => x.id === id)?.name ||
    (id ? "Deleted account" : "Unassigned");
  const phone = (id: string) =>
    users.find((x) => x.id === id)?.phone || "no number";
  /** The rider's phone sent the amount and the days, so the admin must see when they differ */
  const nowCosts = (p: Payment) =>
    p.amount === b.price && p.days === b.days
      ? ""
      : `The price is now ₹${b.price} for ${b.days} days`;
  const live = users.filter((u) => u.online),
    sums = b.totals!;
  const stats = [
    ["Rides now", rides.filter(active).length, "", Route],
    [
      "Online riders",
      live.length,
      `${users.filter((u) => u.approved).length} approved`,
      Scooter,
    ],
    [
      "Fares today",
      "₹" + sums.fares[1],
      `₹${sums.fares[0]} ever, paid to riders`,
      Banknote,
    ],
    [
      "Pass income today",
      "₹" + sums.passes[1],
      `₹${sums.passes[0]} ever · ${sums.autopay} on auto-pay`,
      Wallet,
    ],
  ] as const;
  const matches = (...v: string[]) =>
    v.join(" ").toLowerCase().includes(needle.trim().toLowerCase());
  const found = rides.filter(
    (r) =>
      (tab !== 4 || r.issue) &&
      matches(
        r.id,
        r.passenger,
        r.driver?.name || "",
        r.from.label,
        r.to.label,
        r.status,
        r.issue,
        r.parcel ? "parcel" : "",
      ) &&
      (!filter || r.status === filter),
  );
  const current = rides.find((r) => r.id === ride);
  const list = tx
    .filter(
      (p) =>
        matches(
          p.id,
          p.ride,
          riderName(p.user),
          phone(p.user),
          p.order,
          p.state,
        ) &&
        (!filter || p.user === filter),
    )
    .sort((a, b) => +!!b.claimed - +!!a.claimed);
  const people = users
    .filter((u) => matches(u.name, u.phone, u.plate, u.vehicle))
    .sort((a, b) => b.applied - a.applied);
  const empty = (n: number) =>
    !n ? (
      <tr>
        <td colSpan={7} className="empty">
          {needle || filter
            ? "No matching records"
            : tab === 4
              ? "No issues reported"
              : tab === 3
                ? "Fares and passes will appear here."
                : "New ride requests will appear here."}
        </td>
      </tr>
    ) : null;
  return (
    <main>
      <aside>
        {tabs.map(([t, Icon], i) => (
          <button
            key={t}
            onClick={() => nav(i)}
            className={i === tab ? "chosen" : ""}
          >
            <Icon size={18} color="currentColor" />
            {t}
            {waitingFor[i] > 0 && <b>{waitingFor[i]}</b>}
          </button>
        ))}
      </aside>
      <article>
        <div className="row">
          <div>
            <small>{demo ? "DEMO WORKSPACE" : "OPERATIONS"}</small>
            <h1>{tab ? tabs[tab][0] : "Ride overview"}</h1>
          </div>
          <button
            className={"refresh" + (stale ? " danger" : "")}
            onClick={sync}
          >
            <RefreshCw color="currentColor" size={15} />
            {stale ? "No connection · last update " : "Live · "}
            {clock(b.now)} IST
          </button>
        </div>
        {tab === 0 && (
          <>
            <div className="stats">
              {stats.map(([label, n, more, Icon], i) => (
                <button key={label} onClick={() => nav([1, 2, 3, 3][i])}>
                  <span>
                    <Icon color="currentColor" size={17} />
                    {label}
                  </span>
                  <strong>{n}</strong>
                  {more && <small>{more}</small>}
                  {!i && (
                    <div className="art">
                      <RoadArt />
                    </div>
                  )}
                </button>
              ))}
            </div>
            <Live b={b} open={detail} />
            <p className="today">
              Today: {sums.today.completed} completed · {sums.today.cancelled}{" "}
              cancelled · {sums.today.unmatched} without a rider
            </p>
            <Metrics ask={ask} />
            <div className="summary">
              <section>
                <div className="row">
                  <h2>Available fleet</h2>
                  <button onClick={() => nav(2)}>
                    Manage <ArrowUpRight size={16} color="currentColor" />
                  </button>
                </div>
                <div className="fleet">
                  {categories.map((k) => (
                    <div key={k}>
                      <Vehicle kind={k} w={73} />
                      <span>
                        {k}
                        <strong>
                          {
                            live.filter(
                              (u) =>
                                u.vehicle === k &&
                                !rides.some(
                                  (r) => r.rider === u.id && active(r),
                                ),
                            ).length
                          }
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              </section>
              <section className="trial">
                <div className="row">
                  <h2>Rider pass</h2>
                  <button onClick={() => nav(5)}>
                    Edit <SlidersHorizontal size={16} color="currentColor" />
                  </button>
                </div>
                <h1>
                  ₹{b.price} <em>/ {b.days} days</em>
                </h1>
                <p>{b.settings.trial} days free · 0% ride commission</p>
              </section>
            </div>
          </>
        )}
        {tab === 7 ? (
          <Zones settings={b.settings} save={save} waiting={waiting} />
        ) : tab === 6 ? (
          <Broadcast save={save} demo={demo} waiting={waiting} />
        ) : tab === 5 ? (
          <Config b={b} save={save} />
        ) : (
          <section className="tablebox">
            <div className="row title">
              {tab === 0 ? (
                <>
                  <h2>Latest rides</h2>
                  <button onClick={() => nav(1)}>
                    All rides <ArrowRight color="currentColor" size={16} />
                  </button>
                </>
              ) : (
                <>
                  <input
                    value={needle}
                    placeholder="Search records"
                    onChange={(e) => search(e.target.value)}
                  />
                  {tab === 3 ? (
                    <select
                      value={filter}
                      onChange={(e) => apply(e.target.value)}
                    >
                      <option value="">All riders</option>
                      {users
                        .filter((u) => u.vehicle)
                        .map((u) => (
                          <option value={u.id} key={u.id}>
                            {u.name}
                          </option>
                        ))}
                    </select>
                  ) : (
                    tab !== 2 && (
                      <select
                        value={filter}
                        onChange={(e) => apply(e.target.value)}
                      >
                        <option value="">All statuses</option>
                        {Array.from(new Set(rides.map((r) => r.status))).map(
                          (k) => (
                            <option key={k}>{k}</option>
                          ),
                        )}
                      </select>
                    )
                  )}
                </>
              )}
            </div>
            <div className="scroller">
              <table>
                <thead>
                  <tr>
                    {(tab === 2
                      ? [
                          "Account",
                          "Access",
                          "Vehicle",
                          "Rating",
                          "Pass ends",
                          "Action",
                        ]
                      : tab === 3
                        ? [
                            "Time",
                            "Rider",
                            "Transaction",
                            "Amount",
                            "Status",
                            "Reference",
                            "Action",
                          ]
                        : [
                            "Trip",
                            "Customer",
                            "Rider",
                            tab === 4 ? "Issue" : "Destination",
                            "Fare",
                            "Status",
                            "",
                          ]
                    ).map((v, i) => (
                      <th key={i}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tab === 2 ? (
                    <>
                      {people.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                              }}
                            >
                              {demo && <Avatar />}
                              <div>
                                {u.name}
                                <span>{u.phone}</span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <Tag
                              v={
                                u.approved
                                  ? u.online
                                    ? "online"
                                    : "offline"
                                  : u.applied
                                    ? "applied"
                                    : "customer"
                              }
                            />
                          </td>
                          <td>
                            {u.vehicle || "—"}
                            <span>{u.plate}</span>
                          </td>
                          <td>
                            {score(u).count ? score(u).stars.toFixed(1) : "—"}
                            {score(u).count > 0 && (
                              <span>{score(u).count} ratings</span>
                            )}
                          </td>
                          <td>
                            {u.until ? date(u.until) : "—"}
                            {u.until > 0 && (
                              <span>
                                {u.autopay ? "Auto-pay on" : clock(u.until)}
                              </span>
                            )}
                          </td>
                          <td>
                            <button onClick={() => edit(u)}>
                              {u.approved
                                ? "Manage"
                                : u.applied
                                  ? "Review"
                                  : "Assign rider"}
                            </button>
                          </td>
                        </tr>
                      ))}
                      {empty(people.length)}
                    </>
                  ) : tab === 3 ? (
                    <>
                      {list.map((p) => (
                        <tr key={p.id}>
                          <td>
                            {date(p.created)}
                            <span>{clock(p.created)}</span>
                          </td>
                          <td>
                            {riderName(p.user)}
                            {p.claimed && <span>{phone(p.user)}</span>}
                          </td>
                          <td>
                            {p.ride ? "Ride fare" : "Rider pass"}
                            <span title={p.id}>#{p.id.slice(-8)}</span>
                          </td>
                          <td>
                            ₹{p.amount}
                            {p.claimed && <span>for {p.days} days</span>}
                            {p.claimed && nowCosts(p) && (
                              <span>{nowCosts(p)}</span>
                            )}
                          </td>
                          <td>
                            <Tag v={p.state} />
                          </td>
                          <td>{p.order || "—"}</td>
                          <td>
                            {p.ride &&
                            ["pending", "unpaid"].includes(p.state) ? (
                              <button
                                onClick={() =>
                                  confirm(
                                    `Waive this ₹${p.amount} fare? The rider will not be paid for it.`,
                                  ) && save({ op: "waive", id: p.id })
                                }
                              >
                                Waive
                              </button>
                            ) : p.claimed ? (
                              <div className="row">
                                <button
                                  onClick={() =>
                                    confirm(
                                      `Check that ₹${p.amount} from ${riderName(p.user)}, ${phone(p.user)}, arrived in your bank first. Accept ₹${p.amount} for ${p.days} days?` +
                                        (nowCosts(p) && ` ${nowCosts(p)}.`),
                                    ) && save({ op: "accept", id: p.id })
                                  }
                                >
                                  Accept
                                </button>
                                <button
                                  onClick={() =>
                                    confirm(
                                      `Check that ₹${p.amount} from ${riderName(p.user)}, ${phone(p.user)}, did not arrive in your bank first. Reject it and tell the rider?`,
                                    ) && save({ op: "reject", id: p.id })
                                  }
                                >
                                  Reject
                                </button>
                              </div>
                            ) : !demo && p.sub && p.state === "pending" ? (
                              <button
                                onClick={() => save({ op: "verify", id: p.id })}
                              >
                                Check
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                      {empty(list.length)}
                    </>
                  ) : (
                    <>
                      {found.slice(0, tab ? undefined : 6).map((r) => (
                        <tr key={r.id}>
                          <td>
                            #{r.id.slice(-6)}
                            <span>
                              {clock(r.created)}
                              {r.parcel && " · Parcel"}
                            </span>
                          </td>
                          <td>{r.passenger}</td>
                          <td>{riderName(r.rider)}</td>
                          <td>{tab === 4 ? r.issue : r.to.label}</td>
                          <td>₹{r.fare.amount}</td>
                          <td>
                            <Tag
                              v={
                                tab === 4
                                  ? r.resolved
                                    ? "resolved"
                                    : "open"
                                  : r.status
                              }
                            />
                          </td>
                          <td>
                            <button
                              aria-label="View ride"
                              onClick={() => detail(r.id)}
                            >
                              <ChevronRight color="currentColor" size={17} />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {empty(found.length)}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </article>
      {(user || current) && (
        <div
          className="overlay"
          onClick={() => {
            edit(undefined);
            detail("");
          }}
        >
          <div onClick={(e) => e.stopPropagation()}>
            {user ? (
              <RiderForm
                u={user}
                save={save}
                close={() => edit(undefined)}
                demo={demo}
              />
            ) : (
              current && (
                <section className="drawer">
                  <div className="row">
                    <h2>
                      {current.parcel ? "Parcel" : "Ride"} #
                      {current.id.slice(-6)}
                    </h2>
                    <button onClick={() => detail("")}>
                      <X size={18} color="currentColor" />
                    </button>
                  </div>
                  <Tag v={current.status} />
                  <h2>
                    {[current.from, ...current.via, current.to]
                      .map((p) => p.label)
                      .join(" → ")}
                  </h2>
                  <p>
                    {km(current.fare)} · ₹{current.fare.amount} ·{" "}
                    {current.fare.vehicle} ·{" "}
                    {current.fare.zone || "Legacy trip"} ·{" "}
                    {current.fare.unit === "km"
                      ? "Distance"
                      : current.fare.units +
                        " " +
                        current.fare.unit +
                        " package"}
                  </p>
                  <p>
                    {current.passenger} · {riderName(current.rider)}
                  </p>
                  {current.receiver && (
                    <p>
                      Parcel receiver <b>{current.receiver}</b>
                    </p>
                  )}
                  {current.issue && <p>{current.issue}</p>}
                  {current.issue && !current.resolved && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        save({
                          op: "resolve",
                          id: current.id,
                          reply: new FormData(e.currentTarget).get("reply"),
                        });
                      }}
                    >
                      <input
                        name="reply"
                        required
                        maxLength={250}
                        aria-label="Reply to the person who reported it"
                        placeholder="Reply, sent to the person who reported it"
                      />
                      <button className="primary">Reply and resolve</button>
                    </form>
                  )}
                  {current.reason && <p>{current.reason}</p>}
                  {active(current) && current.status !== "started" && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        save({
                          op: "cancel",
                          id: current.id,
                          reason: new FormData(e.currentTarget).get("reason"),
                        });
                      }}
                    >
                      <input
                        name="reason"
                        required
                        maxLength={250}
                        placeholder="Cancellation reason"
                      />
                      <button className="danger">
                        Cancel {current.parcel ? "parcel" : "ride"}
                      </button>
                    </form>
                  )}
                  {current.status === "started" && (
                    // Enter must not pick between charging and not charging
                    <form onSubmit={(e) => e.preventDefault()}>
                      <input
                        name="reason"
                        required
                        maxLength={250}
                        aria-label="Reason for ending"
                        placeholder="Reason for ending"
                      />
                      {[true, false].map((charge) => (
                        <button
                          key={String(charge)}
                          type="button"
                          className={charge ? "primary" : "danger"}
                          onClick={(e) => {
                            const form = e.currentTarget.form!;
                            if (form.reportValidity())
                              save({
                                op: "end",
                                id: current.id,
                                charge,
                                reason: new FormData(form).get("reason"),
                              });
                          }}
                        >
                          {charge
                            ? `End · charge ₹${current.fare.amount}`
                            : "End · no charge"}
                        </button>
                      ))}
                    </form>
                  )}
                </section>
              )
            )}
          </div>
        </div>
      )}
      {(msg || waiting) && (
        <button className="toast" onClick={() => notice("")}>
          {waiting ? "Saving…" : msg}
          <X color="currentColor" size={16} />
        </button>
      )}
    </main>
  );
}
