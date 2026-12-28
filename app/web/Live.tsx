import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Board, Kind, active, clock } from "../src/data";
import { mapColors, ink } from "../src/Art";
import bike from "../assets/bike.webp";
import auto from "../assets/auto.webp";
import cab from "../assets/cab.webp";
const pictures: Record<Kind, string> = { Bike: bike, Auto: auto, Cab: cab };
/** Names come from people, and Leaflet reads a plain string as HTML */
const text = (s: string) => {
  const e = document.createElement("span");
  e.textContent = s;
  return e;
};
const waits: Record<string, string> = {
  searching: "Finding a rider",
  offered: "Finding a rider",
  confirming: "Customer confirms the fare",
  accepted: "Rider on the way",
  arrived: "At the pickup",
  started: "On the trip",
};
export default function Live({
  b,
  open,
}: {
  b: Board;
  open: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null),
    map = useRef<L.Map>(undefined),
    layer = useRef<L.LayerGroup>(undefined),
    framed = useRef(false);
  const rides = b.rides.filter(active);
  const riders = b.users.filter((u) => u.online && u.pos);
  useEffect(() => {
    const m = L.map(box.current!, { zoomControl: true }).setView(
      [29.15, 75.72],
      12,
    );
    // shortcut: OpenStreetMap's free tiles are for light use, move to a paid tile service when many admins watch
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "© OpenStreetMap contributors",
      // They refuse requests that do not say which site asks
      referrerPolicy: "strict-origin",
    }).addTo(m);
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    const size = new ResizeObserver(() => m.invalidateSize());
    size.observe(box.current!);
    return () => {
      size.disconnect();
      m.remove();
    };
  }, []);
  useEffect(() => {
    const g = layer.current!;
    g.clearLayers();
    const seen: L.LatLngTuple[] = [];
    for (const r of rides) {
      const path = [r.from, ...r.via, r.to].map(
        (p): L.LatLngTuple => [p.lat, p.lng],
      );
      seen.push(...path);
      const pick = () => open(r.id);
      const label = text(
        `${r.passenger} · ${r.from.label} to ${r.to.label} · ${waits[r.status]}`,
      );
      L.polyline(path, { color: mapColors.route, weight: 4, dashArray: "2 8" })
        .on("click", pick)
        .bindTooltip(label, { sticky: true })
        .addTo(g);
      path.forEach((p, i) =>
        L.circleMarker(p, {
          radius: 7,
          weight: 3,
          color: "white",
          fillOpacity: 1,
          fillColor: !i
            ? mapColors.pickup
            : i === path.length - 1
              ? mapColors.route
              : ink,
        })
          .on("click", pick)
          .addTo(g),
      );
    }
    for (const u of riders) {
      const p: L.LatLngTuple = [u.pos.lat, u.pos.lng];
      const ride = rides.find((r) => r.rider === u.id);
      seen.push(p);
      L.marker(p, {
        icon: L.divIcon({
          className: "livemark" + (ride ? " busy" : ""),
          html: `<img alt="" src="${pictures[u.vehicle]}">`,
          iconSize: [48, 38],
        }),
      })
        .on("click", () => ride && open(ride.id))
        .bindTooltip(text(`${u.name} · ${ride ? waits[ride.status] : "Free"}`))
        .addTo(g);
    }
    // Only once, so a refresh never moves the map under the admin's hand
    if (!framed.current && seen.length) {
      framed.current = true;
      map.current!.fitBounds(L.latLngBounds(seen).pad(0.2), { maxZoom: 14 });
    }
  }, [b]);
  return (
    <section className="live">
      <div ref={box} className="livemap" aria-label="Riders and rides now" />
      <div className="livelist">
        <h2>Rides now</h2>
        {!rides.length && <p>No ride is running.</p>}
        {rides.map((r) => (
          <button key={r.id} onClick={() => open(r.id)}>
            <strong>
              {r.from.label} → {r.to.label}
            </strong>
            <span>
              {r.parcel && "Parcel · "}
              {waits[r.status]} · since {clock(r.updated)} · ₹{r.fare.amount}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
