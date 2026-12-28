import React, { useEffect, useState } from "react";
import { BackHandler, Platform, StyleSheet, View } from "react-native";
import { Client, Point, nameOf } from "./data";
import { Btn, Row, Shimmer, StopDot, T, s } from "./UI";
import { ink, muted } from "./Art";
import { PinArea } from "./Map";

/** The map moves under a fixed pin, and the place under it shows as text */
export default function PinMap({
  client,
  start,
  title,
  done,
  back,
}: {
  client: Client;
  start: Point;
  title: string;
  done: (p: Point) => void;
  back: () => void;
}) {
  const [spot, move] = useState(start);
  const [label, name] = useState<string | undefined>(start.label);
  useEffect(() => {
    if (spot === start) return;
    let current = true;
    name(undefined);
    const timer = setTimeout(async () => {
      const text = await nameOf(client, spot);
      if (current) name(text);
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [spot]);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => h.remove();
  }, []);
  return (
    <View style={s.fill}>
      <View style={[s.fill, { overflow: "hidden" }]}>
        <PinArea
          demo={client.demo}
          start={start}
          move={(lat, lng) => move({ lat, lng, label: "" })}
        />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, s.center, { paddingBottom: 62 }]}
        >
          <View
            style={{
              backgroundColor: "white",
              boxShadow: "0 2px 9px #17213138",
              borderRadius: 16,
              paddingHorizontal: 12,
              paddingVertical: 7,
              maxWidth: 260,
            }}
          >
            <T n={13} b={700} c={ink} lines={1}>
              {label?.split(",")[0] || "Finding the address"}
            </T>
          </View>
          <View style={{ width: 3, height: 26, backgroundColor: ink }} />
          <View
            style={{
              width: 12,
              height: 5,
              borderRadius: 6,
              backgroundColor: "#171B2366",
              marginTop: -2,
            }}
          />
        </View>
      </View>
      <View style={[s.footer, { gap: 10, paddingTop: 14 }]}>
        <Row>
          <StopDot
            pickup={title === "Pickup"}
            between={title.startsWith("Stop")}
          />
          <View style={[s.fill, { minHeight: 42, justifyContent: "center" }]}>
            <T n={12} b={700} c={muted}>
              {title}
            </T>
            {label === undefined ? (
              <Shimmer h={18} w="70%" />
            ) : (
              <T n={16} b={800} lines={2}>
                {label}
              </T>
            )}
          </View>
        </Row>
        <Btn
          title={"Confirm " + title.toLowerCase()}
          arrow
          disabled={!label}
          on={() => done({ ...spot, label: label! })}
        />
      </View>
    </View>
  );
}
