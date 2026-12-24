import React, { useState, useEffect } from "react";
import { Ask, clock } from "../src/data";
export default function Metrics({ ask }: { ask: Ask }) {
  const [data, set] = useState<{
    time: number;
    groups: Record<string, number[]>;
  }>();
  useEffect(() => {
    let on = true;
    async function load() {
      try {
        let v = await ask({ op: "metrics" });
        if (on) set(v);
      } catch {
        if (on) set(undefined);
      }
    }
    load();
    const h = setInterval(load, 5000);
    return () => {
      on = false;
      clearInterval(h);
    };
  }, [ask]);
  if (!data) return null;
  const g = data.groups;
  return (
    <section
      style={{
        marginBottom: 18,
        padding: "16px 22px",
        display: "flex",
        gap: 15,
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        fontSize: 14,
      }}
    >
      <strong>Last 24 hours · Test activity</strong>
      <span>{g["trip.completed"]?.[0] ?? 0} completed</span>
      <span>{g["trip.cancelled"]?.[0] ?? 0} cancelled</span>
      <span>₹{g["fare.settling"]?.[1] ?? 0} awaiting settlement</span>
      <span>₹{g["fare.settled"]?.[1] ?? 0} settled</span>
      <span>₹{g["fare.cash"]?.[1] ?? 0} cash</span>
      <small>{clock(data.time)} IST</small>
    </section>
  );
}
