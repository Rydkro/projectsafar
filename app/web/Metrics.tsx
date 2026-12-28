import React, { useState, useEffect } from "react";
import { Ask } from "../src/data";
export default function Metrics({ ask }: { ask: Ask }) {
  const [data, set] = useState<{
    time: number;
    groups: Record<"day" | "month", Record<string, number[]>>;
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
    const h = setInterval(load, 15000);
    return () => {
      on = false;
      clearInterval(h);
    };
  }, [ask]);
  if (!data) return null;
  return (
    <section
      style={{
        marginBottom: 18,
        padding: "16px 22px",
        display: "grid",
        gridTemplateColumns: "repeat(6, auto)",
        gap: 15,
        overflowX: "auto",
        fontSize: 14,
      }}
    >
      {(["day", "month"] as const).map((span) => {
        const g = data.groups[span];
        return (
          <React.Fragment key={span}>
            <strong>Last {span === "day" ? "24 hours" : "30 days"}</strong>
            <span>{g["trip.completed"]?.[0] ?? 0} completed</span>
            <span>{g["trip.cancelled"]?.[0] ?? 0} cancelled</span>
            <span>{g["trip.unmatched"]?.[0] ?? 0} without a rider</span>
            <span>₹{g["fare.paid"]?.[1] ?? 0} fares paid</span>
            <span>₹{g["pass.paid"]?.[1] ?? 0} passes</span>
          </React.Fragment>
        );
      })}
    </section>
  );
}
