import React, { useState } from "react";
import { ArrowUpRight, Clock, MapPin, Plus, X } from "../src/Icons";
import { Zone, Settings, Ask, Kind } from "../src/data";
import { Vehicle, green } from "../src/Art";
import "./zones.css";
const types: Kind[] = ["Bike", "Auto", "Cab"];
const days = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const blank: Zone = {
  id: "",
  name: "",
  lat: 29.137,
  lng: 75.73,
  radius: 5,
  enabled: false,
  prices: [
    [12, 120, 800],
    [18, 180, 1200],
    [26, 300, 2000],
  ],
  parcel: [15, 22, 32],
  periods: [],
};
export default function Zones({
  settings,
  save,
  waiting,
}: {
  settings: Settings;
  save: Ask;
  waiting: boolean;
}) {
  const [draft, edit] = useState<Zone>(),
    [revision, rev] = useState(settings.zones_rev);
  const [saved, select] = useState(""),
    [opened, reopen] = useState(0);
  const z =
    draft ||
    settings.zones.find((x) => x.name === saved) ||
    settings.zones[0] ||
    blank;
  const change = (v: Partial<Zone>) => {
    if (!draft) rev(settings.zones_rev);
    edit({ ...z, ...v });
  };
  const choose = (v: Zone) => {
    rev(settings.zones_rev);
    edit(v);
    // Remount the form so no typed value outlives the draft it belonged to
    reopen((n) => n + 1);
  };
  const field = (
    label: string,
    key: "lat" | "lng" | "radius",
    min: number,
    max: number,
  ) => (
    <label>
      {label}
      <input
        key={z.id + key}
        type="number"
        step="any"
        min={min}
        max={max}
        required
        defaultValue={z[key]}
        onChange={(e) => change({ [key]: Number(e.target.value) })}
      />
    </label>
  );
  return (
    <div className="zones">
      <div className="row">
        <div className="zonechips">
          {settings.zones.map((a) => (
            <button
              key={a.id}
              className={z.id === a.id ? "chosen" : "refresh"}
              onClick={() => choose(a)}
            >
              <MapPin size={15} color="currentColor" />
              {a.name}
              {!a.enabled ? " · paused" : ""}
            </button>
          ))}
        </div>
        <button className="primary" onClick={() => choose({ ...blank })}>
          <Plus size={17} color="currentColor" />
          New zone
        </button>
      </div>
      <form
        key={(z.id || "add") + opened}
        className="config"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await save({
              op: "zone",
              zone: z,
              revision: draft ? revision : settings.zones_rev,
            })
          ) {
            select(z.name.trim());
            edit(undefined);
          }
        }}
      >
        <section>
          <div className="row">
            <h2>Pickup area</h2>
            <label className="zoneToggle">
              <input
                type="checkbox"
                checked={z.enabled}
                onChange={(e) => change({ enabled: e.target.checked })}
              />
              {z.enabled ? "Active" : "Paused"}
            </label>
          </div>
          <p>
            Only the pickup must be inside the circle. In overlapping areas the
            smallest circle wins, then the nearest centre.
          </p>
          <div className="fields">
            <label>
              Zone name
              <input
                required
                maxLength={60}
                value={z.name}
                placeholder="e.g. Agroha"
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            {field("Latitude", "lat", 6, 38)}
            {field("Longitude", "lng", 68, 98)}
            {field("Radius · km", "radius", 0.1, 250)}
          </div>
          <a
            href={
              "https://www.google.com/maps/search/?api=1&query=" +
              z.lat +
              "," +
              z.lng
            }
            target="_blank"
            rel="noreferrer"
          >
            View centre in Google Maps <ArrowUpRight size={14} color={green} />
          </a>
        </section>
        <section>
          <h2>Standard fares</h2>
          <p>
            Each booking uses one price column. Totals stay fixed after booking.
          </p>
          <div className="zgrid">
            <small>Vehicle</small>
            <small>₹ / km</small>
            <small>Parcel ₹&nbsp;/&nbsp;km</small>
            <small>₹ / hour</small>
            <small>₹ / day</small>
            {types.map((k, i) => (
              <React.Fragment key={k}>
                <div className="zvehicle">
                  <Vehicle kind={k} w={52} />
                  {k}
                </div>
                {["km", "hour", "day"].map((unit, j) => (
                  <React.Fragment key={unit}>
                    <input
                      aria-label={k + " per " + unit}
                      type="number"
                      min={1}
                      max={[500, 10000, 100000][j]}
                      required
                      value={z.prices[i][j] || ""}
                      onChange={(e) =>
                        change({
                          prices: z.prices.map((row, a) =>
                            row.map((v, b) =>
                              a === i && b === j ? +e.target.value : v,
                            ),
                          ),
                        })
                      }
                    />
                    {unit === "km" && (
                      <input
                        aria-label={k + " parcel per km"}
                        type="number"
                        min={z.prices[i][0] || 1}
                        max={500}
                        required
                        value={z.parcel[i] || ""}
                        onChange={(e) =>
                          change({
                            parcel: z.parcel.map((v, a) =>
                              a === i ? +e.target.value : v,
                            ),
                          })
                        }
                      />
                    )}
                  </React.Fragment>
                ))}
              </React.Fragment>
            ))}
          </div>
        </section>
        <section>
          <div className="row">
            <h2>Weekly schedule</h2>
            <button
              type="button"
              className="refresh"
              onClick={() =>
                change({
                  periods: [
                    ...z.periods,
                    {
                      day: 0,
                      start: 8,
                      end: 10,
                      rates: z.prices.map((p) => p[0]),
                    },
                  ],
                })
              }
            >
              <Clock size={15} color="currentColor" />
              Add window
            </button>
          </div>
          <p>
            Override ₹/km for specific hours in IST. Other times use standard
            fares. Split overnight windows at midnight.
          </p>
          <p>
            In a window a parcel costs the same extra per km as at other times.
          </p>
          {z.periods.map((p, i) => {
            const update = (v: Partial<typeof p>) =>
              change({
                periods: z.periods.map((q, a) =>
                  a === i ? { ...p, ...v } : q,
                ),
              });
            return (
              <div className="zperiod" key={i}>
                <label>
                  Weekday
                  <select
                    value={p.day}
                    onChange={(e) => update({ day: +e.target.value })}
                  >
                    {days.map((d, j) => (
                      <option key={d} value={j}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                {(["start", "end"] as const).map((k) => (
                  <label key={k}>
                    {k === "start" ? "From" : "Until"}
                    <select
                      value={p[k]}
                      onChange={(e) => update({ [k]: +e.target.value })}
                    >
                      {Array.from(
                        { length: 24 },
                        (_, j) => j + (k === "end" ? 1 : 0),
                      ).map((h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, "0")}:00
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {types.map((k, j) => (
                  <label key={k}>
                    {k} ₹/km
                    <input
                      type="number"
                      min={1}
                      max={500}
                      required
                      value={p.rates[j] || ""}
                      onChange={(e) =>
                        update({
                          rates: p.rates.map((r, a) =>
                            a === j ? +e.target.value : r,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <button
                  aria-label="Remove window"
                  type="button"
                  className="danger"
                  onClick={() =>
                    change({ periods: z.periods.filter((_, a) => a !== i) })
                  }
                >
                  <X size={16} color="currentColor" />
                </button>
              </div>
            );
          })}
        </section>
        <div className="row">
          <p>Existing rides keep the agreed fare.</p>
          <button disabled={waiting} className="primary">
            {waiting ? "Saving…" : "Save zone"}
          </button>
        </div>
      </form>
    </div>
  );
}
