import React, { ReactNode, useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, View } from "react-native";
import Svg, { Line } from "react-native-svg";
import { Fare, Kind, brief } from "./data";
import {
  Picture,
  Vehicle,
  edge,
  green,
  ink,
  muted,
  primary,
  surface,
} from "./Art";
import { Row, StopDot, T, s } from "./UI";
import { Rise, useGlide, useReducedMotion } from "./Motion";
const useNativeDriver = Platform.OS !== "web";
/** How close a gliding highlight is to number i: 1 on it, 0 one step away */
const near = (x: Animated.Value, i: number) =>
  x.interpolate({
    inputRange: [i - 1, i, i + 1],
    outputRange: [0, 1, 0],
    extrapolate: "clamp",
  });
/** What the trip is for: a black bar in which a white half with a saffron edge glides to the chosen one */
export function Services({
  parcel,
  on,
  low,
}: {
  parcel: boolean;
  on: (parcel: boolean) => void;
  low: boolean;
}) {
  const [w, size] = useState(0);
  const x = useGlide(parcel ? 1 : 0);
  const half = (w - 10) / 2;
  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => size(e.nativeEvent.layout.width)}
      style={{
        flexDirection: "row",
        padding: 5,
        borderRadius: 30,
        backgroundColor: ink,
        boxShadow: "0 6px 16px #17213133",
      }}
    >
      {!!w && (
        <Animated.View
          style={{
            position: "absolute",
            top: 5,
            bottom: 5,
            left: 5,
            width: half,
            borderRadius: 25,
            backgroundColor: "white",
            borderWidth: 3,
            borderColor: primary,
            transform: [{ translateX: Animated.multiply(x, half) }],
          }}
        />
      )}
      {(["Bike", "Parcel"] as const).map((of, i) => {
        const label = i ? "Parcel" : "Ride";
        return (
          <Pressable
            key={of}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: parcel === !!i }}
            onPress={() => on(!!i)}
            style={[
              s.fill,
              s.center,
              { flexDirection: "row", gap: 9, minHeight: low ? 40 : 50 },
            ]}
          >
            <Animated.View
              style={{
                transform: [
                  {
                    scale: near(x, i).interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.86, 1.08],
                    }),
                  },
                ],
              }}
            >
              <Picture of={of} w={low ? 32 : 40} />
            </Animated.View>
            {/* White on the bar, black once the white half is under it */}
            <View>
              <T n={low ? 15 : 17} b={800} c="white" lines={1}>
                {label}
              </T>
              <Animated.View
                aria-hidden
                importantForAccessibility="no-hide-descendants"
                style={{ position: "absolute", opacity: near(x, i) }}
              >
                <T n={low ? 15 : 17} b={800} c={ink} lines={1}>
                  {label}
                </T>
              </Animated.View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
/** All vehicles side by side, so every price shows at once. One frame glides to the chosen one */
export function Tiles({
  options,
  kind,
  on,
  parcel,
  low,
}: {
  options: Fare[];
  kind: Kind;
  on: (kind: Kind) => void;
  parcel: boolean;
  low: boolean;
}) {
  const [w, size] = useState(0);
  const x = useGlide(options.findIndex((f) => f.vehicle === kind));
  const gap = low ? 7 : 10;
  const each = (w - gap * (options.length - 1)) / options.length;
  const pic = Math.min(low ? 58 : 84, each * 0.74);
  return (
    <View
      accessibilityRole="radiogroup"
      onLayout={(e) => size(e.nativeEvent.layout.width)}
      style={{ flexDirection: "row", gap, minHeight: low ? 122 : 168 }}
    >
      {!!w && (
        <Animated.View
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            width: each,
            borderRadius: 24,
            borderWidth: 2.5,
            borderColor: primary,
            transform: [{ translateX: Animated.multiply(x, each + gap) }],
          }}
        />
      )}
      {!!w &&
        options.map((f, i) => {
          const seats = f.vehicle === "Bike" ? 1 : f.vehicle === "Auto" ? 3 : 4;
          const chosen = near(x, i);
          return (
            <Rise key={f.vehicle} i={i} style={{ width: each }}>
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel={`${f.vehicle}, ₹${f.amount}, ${f.eta} min away${parcel ? "" : `, ${seats} seat${seats > 1 ? "s" : ""}`}`}
                accessibilityState={{ checked: f.vehicle === kind }}
                onPress={() => on(f.vehicle)}
                style={[s.fill, s.center]}
              >
                <Animated.View
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    borderRadius: 24,
                    borderWidth: 1.5,
                    borderColor: edge,
                    opacity: Animated.subtract(1, chosen),
                  }}
                />
                <Animated.View
                  style={{
                    transform: [
                      {
                        scale: chosen.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.84, 1.04],
                        }),
                      },
                    ],
                  }}
                >
                  <Vehicle kind={f.vehicle} w={pic} parcel={parcel} />
                </Animated.View>
                <T n={low ? 14 : 16} b={800}>
                  {f.vehicle}
                </T>
                <T n={12} c={muted}>
                  {f.eta} min away
                </T>
                <T n={low ? 17 : 21} b={800} style={{ marginTop: low ? 2 : 6 }}>
                  ₹{f.amount}
                </T>
              </Pressable>
            </Rise>
          );
        })}
    </View>
  );
}
const PIC = 60,
  TRAIL = [0.22, 0.5, 1];
/** The trip as one line from start to end with the vehicle on it. The same line on every screen */
export function Road({
  kind,
  parcel = false,
  stops = 0,
  progress,
}: {
  kind: Kind;
  parcel?: boolean;
  stops?: number;
  /** How far it is, 0 to 1. Without it the vehicle keeps driving: someone is being looked for */
  progress?: number;
}) {
  const [w, size] = useState(0);
  const still = useReducedMotion();
  const looking = progress === undefined;
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (progress !== undefined || still) {
      const go = Animated.timing(x, {
        toValue: progress ?? 0.5,
        duration: still ? 0 : 900,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver,
        isInteraction: false,
      });
      go.start();
      return () => go.stop();
    }
    x.setValue(0);
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: 1,
        duration: 2500,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver,
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [progress, still, x]);
  const at = (from: number, to: number) =>
    x.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const [first, last] = looking ? [-PIC, w] : [8, w - PIC - 8];
  const line = { height: 4, borderRadius: 2 };
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => size(e.nativeEvent.layout.width)}
      style={{ height: PIC * 0.8 + 10, overflow: "hidden" }}
    >
      <View
        style={{
          ...line,
          marginTop: PIC * 0.8 + 1,
          backgroundColor: "#BCC6D1",
        }}
      />
      {!!w && (
        <>
          <View
            style={{
              ...line,
              position: "absolute",
              top: PIC * 0.8 + 1,
              left: 0,
              right: 0,
              overflow: "hidden",
            }}
          >
            <Animated.View
              style={{
                flexDirection: "row",
                width: looking ? 126 : w,
                transform: [
                  {
                    translateX: looking
                      ? at(first - 110, last - 110)
                      : at(first + PIC / 2 - w, last + PIC / 2 - w),
                  },
                ],
              }}
            >
              {(looking ? TRAIL : [1]).map((opacity) => (
                <View
                  key={opacity}
                  style={{
                    ...s.fill,
                    height: 4,
                    opacity,
                    backgroundColor: primary,
                  }}
                />
              ))}
            </Animated.View>
          </View>
          <View style={{ position: "absolute", left: 0, bottom: 0 }}>
            <StopDot pickup />
          </View>
          {Array.from({ length: stops }, (_, i) => (
            <View
              key={i}
              style={{
                position: "absolute",
                left: (w * (i + 1)) / (stops + 1) - 5,
                top: PIC * 0.8 - 2,
                width: 10,
                height: 10,
                borderRadius: 5,
                borderWidth: 2.5,
                borderColor: "white",
                backgroundColor: ink,
              }}
            />
          ))}
          <View style={{ position: "absolute", right: 0, bottom: 0 }}>
            <StopDot pickup={false} />
          </View>
          <Animated.View
            style={{
              position: "absolute",
              transform: [{ translateX: at(first, last) }],
            }}
          >
            <Vehicle kind={kind} w={PIC} parcel={parcel} />
          </Animated.View>
        </>
      )}
    </View>
  );
}
/** The names under the two ends of the line, with the rest of each address below */
export function Ends({ from, to }: { from: string; to: string }) {
  return (
    <Row g={18} style={{ alignItems: "flex-start" }}>
      {[from, to].map((label, i) => {
        const name = brief(label),
          rest = label.slice(name.length).replace(/^,\s*/, "");
        const textAlign = i ? "right" : "left";
        return (
          <View key={i} style={[s.fill, { gap: 2 }]}>
            <T b={800} n={16} lines={2} style={{ textAlign }}>
              {name}
            </T>
            {!!rest && (
              <T n={12} c={muted} lines={2} style={{ textAlign }}>
                {rest}
              </T>
            )}
          </View>
        );
      })}
    </Row>
  );
}
/** A ticket: its parts are torn off along the dotted line. A `solid` part is saffron, for white text */
export function Stub({
  parts,
}: {
  parts: (false | { solid?: boolean; body: ReactNode })[];
}) {
  return (
    <View
      style={{ borderRadius: 26, backgroundColor: surface, overflow: "hidden" }}
    >
      {parts
        .filter((x) => !!x)
        .map(({ solid, body }, i) => (
          <View
            key={i}
            style={{
              paddingHorizontal: 18,
              paddingVertical: 15,
              backgroundColor: solid ? primary : "transparent",
            }}
          >
            {i > 0 && (
              <>
                <Svg
                  height={3}
                  width="100%"
                  style={{ position: "absolute", top: -1.5, left: 18 }}
                >
                  <Line
                    x1={2}
                    y1={1.5}
                    x2="100%"
                    y2={1.5}
                    stroke={solid ? "white" : "#9AA6B4"}
                    strokeWidth={2.4}
                    strokeDasharray="0.1 8"
                    strokeLinecap="round"
                  />
                </Svg>
                {["left", "right"].map((side) => (
                  <View
                    key={side}
                    style={{
                      position: "absolute",
                      top: -10,
                      [side]: -10,
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: "white",
                    }}
                  />
                ))}
              </>
            )}
            {body}
          </View>
        ))}
    </View>
  );
}
/** The number to look for on the street, as it looks on the vehicle */
export function Plate({ text }: { text: string }) {
  return (
    <View
      style={{
        alignSelf: "flex-start",
        borderRadius: 6,
        borderWidth: 1.5,
        borderColor: ink,
        paddingHorizontal: 7,
        paddingVertical: 1.5,
        backgroundColor: "white",
      }}
    >
      <T n={13} b={800} lines={1} style={{ letterSpacing: 0.7 }}>
        {text}
      </T>
    </View>
  );
}
/** A few heartbeats: this phone is listening for requests now */
export function Beat() {
  const v = useRef(new Animated.Value(0)).current;
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.timing(v, {
        toValue: 1,
        duration: 1900,
        easing: Easing.out(Easing.quad),
        useNativeDriver,
        isInteraction: false,
      }),
      // Forever would keep the screen drawing, and riders leave the app open all day
      { iterations: 3 },
    );
    loop.start();
    return () => loop.stop();
  }, [still, v]);
  const dot = {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: green,
  };
  return (
    <View style={[s.center, { width: 34, height: 34 }]}>
      <Animated.View
        style={{
          ...dot,
          position: "absolute",
          opacity: v.interpolate({
            inputRange: [0, 1],
            outputRange: [0.45, 0],
          }),
          transform: [
            {
              scale: v.interpolate({
                inputRange: [0, 1],
                outputRange: [1, 2.6],
              }),
            },
          ],
        }}
      />
      <View style={dot} />
    </View>
  );
}
