import React, { useState, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  BatteryFull,
  Panels,
  RotateCcw,
  Signal,
  Smartphone,
  Wifi,
} from "../src/Icons";
import Mobile from "../src/Mobile";
import { Mark } from "../src/Art";
import { Client, Ask, post } from "../src/data";
import { away } from "../src/Motion";
import { Space } from "../src/Space";
import { Guard } from "../src/UI";
import binary from "./rydkro_core.wasm?url";
import Admin from "./Admin";
import "./style.css";
const offline =
  !!document.querySelector("meta[name=rydkro-preview]") ||
  location.protocol === "file:" ||
  location.search.includes("preview") ||
  location.protocol === "blob:" ||
  location.pathname.endsWith("Preview.html");
let wasm: any;
function transport(who: string): Ask {
  return async (data) => {
    const bytes = new TextEncoder().encode(
      JSON.stringify({
        ...data,
        who,
        nonce:
          "r" +
          Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
            n.toString(16).padStart(2, "0"),
          ).join(""),
        secret: String(Math.floor(1000 + Math.random() * 9000)),
        time: Math.floor(Date.now() / 1000),
      }),
    );
    const pos = wasm.reserve(bytes.length);
    new Uint8Array(wasm.memory.buffer, pos, bytes.length).set(bytes);
    const addr = wasm.run();
    const response = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(wasm.memory.buffer, addr, wasm.size()),
      ),
    );
    if (response.error) throw Error(response.error);
    return response;
  };
}
function Brand() {
  return (
    <div className="brand">
      <Mark size={36} />
      Rydkro
    </div>
  );
}
const load = async (id: string, demo: boolean) => {
  if (offline) return transport(id);
  const signIn = async () => {
    let r = await post(
      "",
      "",
      "session",
    )(demo ? { mode: "demo", id } : { mode: "admin", key: id });
    return post("", r.token);
  };
  let ask = await signIn();
  if (!demo) return ask;
  // A server restart ends the admin session
  return async (v: Record<string, unknown>) => {
    try {
      return await ask(v);
    } catch (e: any) {
      if (e.message !== "Sign in again") throw e;
      ask = await signIn();
      return ask(v);
    }
  };
};
function Phone({ client, side }: { client: Client; side: string }) {
  return (
    <div className={"phone " + side}>
      <div className="screen">
        <div className="status">
          <span>9:41</span>
          <i />
          <span>
            <Signal color="currentColor" size={15} />
            <Wifi color="currentColor" size={14} />
            <BatteryFull color="currentColor" size={18} />
          </span>
        </div>
        <Mobile client={client} top={34} bottom={15} />
        <div className="homebar" />
      </div>
    </div>
  );
}
function Web() {
  const [admin, desk] = useState(false),
    [demo, show] = useState<boolean>(),
    [key, secret] = useState(""),
    [error, err] = useState(""),
    [version, restart] = useState(0),
    [leaving, leave] = useState(false),
    [actor, choose] = useState("rider"),
    [single, side] = useState("customer");
  const [users, connect] = useState<Record<string, Ask>>({});
  async function boot() {
    try {
      let test = offline;
      if (offline) {
        let bytes = Uint8Array.from(atob(binary.split(",")[1]), (c) =>
          c.charCodeAt(0),
        );
        wasm = (await WebAssembly.instantiate(bytes, {})).instance.exports;
      } else test = (await (await fetch("/api/status")).json()).demo;
      show(test);
      if (test) {
        let ids = [
          "admin",
          "customer",
          "rider",
          "second",
          "auto",
          "cab",
          "new",
        ];
        let entries = await Promise.all(
          ids.map(async (id) => [id, await load(id, true)]),
        );
        connect(Object.fromEntries(entries));
      } else desk(true);
    } catch (e: any) {
      err(e.message);
    }
  }
  useEffect(() => {
    boot();
  }, []);
  const customer = useMemo<Client>(
    () => ({
      preview: true,
      demo: true,
      site: offline ? undefined : location.origin,
      ask: async (v) => {
        let out = await users.customer(v);
        if (v.op === "book") {
          choose(
            v.vehicle === "Bike"
              ? "rider"
              : v.vehicle === "Auto"
                ? "auto"
                : "cab",
          );
        }
        return out;
      },
    }),
    [users],
  );
  const rider = useMemo<Client>(
    () => ({
      preview: true,
      demo: true,
      site: offline ? undefined : location.origin,
      ask: users[actor],
      initialRider: actor !== "new",
    }),
    [users, actor],
  );
  async function login(e: React.FormEvent) {
    e.preventDefault();
    try {
      const a = await load(key, false);
      secret("");
      err("");
      leave(true);
      await away();
      leave(false);
      connect({
        admin: async (v) => {
          try {
            return await a(v);
          } catch (e: any) {
            if (e.message === "Sign in again") {
              connect({});
              err("Your session ended. Sign in again.");
            }
            throw e;
          }
        },
      });
    } catch (e: any) {
      err(e.message);
    }
  }
  function logout() {
    users.admin?.({ op: "logout" }).catch(() => {});
    connect({});
  }
  async function reset() {
    if (!offline) return;
    await users.admin({ op: "reset" });
    choose("rider");
    restart((v) => v + 1);
  }
  if (demo === false && !users.admin)
    return (
      <div className="entry">
        <Space leaving={leaving} />
        <div className="access">
          <div className="wordmark">RyD</div>
          <form className="login" onSubmit={login}>
            <h1>Admin sign-in</h1>
            <input
              type="password"
              aria-label="Admin access token"
              placeholder="Access token"
              autoComplete="current-password"
              value={key}
              onChange={(e) => secret(e.target.value)}
            />
            <button className="primary" disabled={leaving}>
              Continue <ArrowRight size={17} color="currentColor" />
            </button>
            {error && <p role="alert">{error}</p>}
          </form>
        </div>
      </div>
    );
  return (
    <div className={"shell " + (admin ? "desk" : "preview") + " " + single}>
      <header>
        <Brand />
        {demo ? (
          <>
            <div className="navglass">
              <nav>
                <button
                  className={!admin ? "chosen" : ""}
                  onClick={() => desk(false)}
                >
                  <Smartphone color="currentColor" size={16} />
                  Ride preview
                </button>
                <button
                  className={admin ? "chosen" : ""}
                  onClick={() => desk(true)}
                >
                  <Panels color="currentColor" size={16} />
                  Admin panel
                </button>
              </nav>
            </div>
            <div className="right">
              {offline ? (
                <button aria-label="Reset demo" onClick={reset}>
                  <RotateCcw color="currentColor" size={15} />
                  <span>Reset demo</span>
                </button>
              ) : (
                <small>Test server</small>
              )}
            </div>
          </>
        ) : (
          <div className="right">
            {users.admin && <button onClick={logout}>Sign out</button>}
          </div>
        )}
      </header>
      {!users.admin ? (
        <div className="loading">{error || "Starting Rydkro."}</div>
      ) : (
        <>
          {demo && (
            <div hidden={admin}>
              <div className="switcher">
                <button
                  className={single === "customer" ? "chosen" : ""}
                  onClick={() => side("customer")}
                >
                  Customer
                </button>
                <button
                  className={single === "driver" ? "chosen" : ""}
                  onClick={() => side("driver")}
                >
                  Rider
                </button>
              </div>
              <div className="stage" key={version}>
                <Phone client={customer} side="left" />
                <Phone key={actor} client={rider} side="second" />
              </div>
              <footer>
                <span className="foottext">
                  <i /> {offline ? "Offline demo" : "Test server"} · Sample
                  routes and payments
                </span>
                <label>
                  Rider
                  <select
                    aria-label="Test rider"
                    value={actor}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="rider">Aman · Bike</option>
                    <option value="second">Nikhil · Bike</option>
                    <option value="auto">Karan · Auto</option>
                    <option value="cab">Meera · Cab</option>
                    <option value="new">Ravi · New account</option>
                  </select>
                </label>
              </footer>
            </div>
          )}
          {admin && <Admin key={version} ask={users.admin} demo={!!demo} />}
        </>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <Guard>
    <Web />
  </Guard>,
);
