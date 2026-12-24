import React, { ReactNode, useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  ViewStyle,
  useWindowDimensions,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { ink, orange, saffron, Vehicle } from "./Art";
const useNativeDriver = Platform.OS !== "web";
// Phones set to reduce motion get every screen in its finished state
let still = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => (still = v));
AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => (still = v));
export function spring(v: Animated.Value, toValue: number, delay = 0) {
  if (still) v.setValue(toValue);
  else
    Animated.spring(v, {
      toValue,
      delay,
      stiffness: 190,
      damping: 17,
      mass: 1,
      useNativeDriver,
    }).start();
}
/** The quick side-to-side of a refused code */
export function jolt(v: Animated.Value) {
  if (still) return;
  Animated.sequence(
    [-8, 7, -5, 3, 0].map((toValue) =>
      Animated.timing(v, { toValue, duration: 75, useNativeDriver }),
    ),
  ).start();
}
export function Rise({
  i = 0,
  pop = false,
  style,
  children,
}: {
  i?: number;
  pop?: boolean;
  style?: ViewStyle;
  children: ReactNode;
}) {
  const v = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => spring(v, 1, i * 55), []);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v.interpolate({
            inputRange: [0, 0.6],
            outputRange: [0, 1],
            extrapolate: "clamp",
          }),
          transform: pop
            ? [{ scale: v }]
            : [
                {
                  translateY: v.interpolate({
                    inputRange: [0, 1],
                    outputRange: [26, 0],
                  }),
                },
              ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
const exit = 780;
/** Resolves once the bike has left the screen */
export const away = () =>
  new Promise<void>((done) => setTimeout(done, still ? 0 : exit));
const block = 400,
  dash = 46;
/** ride: sunrise, riding · park: rolls in and stops · go: rides off · set: rides off as the sun sets */
export function Scene({
  mode,
  height = 236,
}: {
  mode: "ride" | "park" | "go" | "set";
  height?: number;
}) {
  const { width } = useWindowDimensions();
  const make = (n = 0) => useRef(new Animated.Value(n)).current;
  const sun = make(still ? 1 : 0),
    bike = make(still ? 1 : 0),
    road = make(),
    city = make(),
    beat = make(),
    ring = make();
  const leaving = mode === "go" || mode === "set";
  useEffect(() => {
    spring(sun, mode === "set" ? 0 : 1);
    if (still) return;
    if (leaving) {
      const off = Animated.timing(bike, {
        toValue: 2,
        duration: exit,
        easing: Easing.bezier(0.6, -0.12, 0.8, 0.4),
        useNativeDriver,
      });
      off.start();
      return () => off.stop();
    }
    spring(bike, 1, 160);
    const cycle = (v: Animated.Value, duration: number) => {
      v.setValue(0);
      return Animated.loop(
        Animated.timing(v, {
          toValue: 1,
          duration,
          easing: Easing.linear,
          useNativeDriver,
        }),
      );
    };
    const moves =
      mode === "park"
        ? [
            Animated.timing(road, {
              toValue: 14,
              duration: 1500,
              easing: Easing.out(Easing.cubic),
              useNativeDriver,
            }),
            cycle(ring, 2600),
          ]
        : [
            cycle(road, 210),
            cycle(city, 14000),
            cycle(beat, 420),
            cycle(ring, 2600),
          ];
    moves.forEach((m) => m.start());
    return () => moves.forEach((m) => m.stop());
  }, [mode]);
  const ground = 46,
    size = height * 0.7;
  const climb = {
    translateY: sun.interpolate({
      inputRange: [0, 1],
      outputRange: [height, 0],
    }),
  };
  const wave = (offset: number) =>
    Animated.modulo(Animated.add(ring, offset), 1);
  const gust = (offset: number) =>
    Animated.modulo(Animated.add(Animated.multiply(ring, 3), offset), 1);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ height, overflow: "hidden" }}
    >
      {[0, 0.5].map((offset) => (
        <Animated.View
          key={offset}
          style={[
            a.sun,
            {
              width: size,
              height: size,
              marginLeft: -size / 2,
              borderRadius: size,
              bottom: ground - size * 0.16,
              borderWidth: 3,
              borderColor: saffron,
              transform: [
                climb,
                {
                  // Snaps back behind the sun; fading out would turn it pale
                  scale: wave(offset).interpolate({
                    inputRange: [0, 0.88, 1],
                    outputRange: [1, 1.6, 1],
                  }),
                },
              ],
            },
          ]}
        />
      ))}
      <Animated.View
        style={[
          a.sun,
          {
            width: size,
            height: size,
            marginLeft: -size / 2,
            borderRadius: size,
            bottom: ground - size * 0.16,
            backgroundColor: saffron,
            transform: [climb],
          },
        ]}
      />
      <Animated.View
        style={[
          a.row,
          {
            bottom: ground - 1,
            transform: [
              {
                translateX: city.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -block],
                }),
              },
            ],
          },
        ]}
      >
        {Array.from({ length: Math.ceil(width / block) + 1 }, (_, i) => (
          <Svg key={i} width={block} height={70} viewBox="0 0 400 70">
            <Path
              d="M0 70V40H22V26H44V40H58V52H74V24H84V12H88V24H98V46H118V34Q132 10 146 34V46H160V57H178V31H206V48H222V36H232V24H252V36H262V55H284V42Q297 22 310 42V55H326V33H352V46H372V57H400V70Z"
              fill={orange}
            />
          </Svg>
        ))}
      </Animated.View>
      <View style={[a.road, { height: ground }]}>
        <Animated.View
          style={[
            a.row,
            {
              top: 24,
              gap: dash / 2,
              transform: [
                {
                  translateX: Animated.modulo(road, 1).interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, -dash],
                  }),
                },
              ],
            },
          ]}
        >
          {Array.from({ length: Math.ceil(width / dash) + 2 }, (_, i) => (
            <View key={i} style={a.dash} />
          ))}
        </Animated.View>
      </View>
      {mode === "ride" &&
        [
          [0, 64, 74],
          [0.4, 98, 46],
          [0.72, 128, 60],
        ].map(([offset, bottom, length]) => (
          <Animated.View
            key={bottom}
            style={[
              a.gust,
              {
                bottom,
                width: length,
                transform: [
                  {
                    translateX: gust(offset).interpolate({
                      inputRange: [0, 1],
                      outputRange: [width, -length],
                    }),
                  },
                ],
              },
            ]}
          />
        ))}
      <Animated.View
        style={[
          a.sun,
          {
            marginLeft: -92,
            bottom: 17,
            transform: [
              {
                translateX: bike.interpolate({
                  inputRange: [0, 1, 2],
                  outputRange: [-width, 0, width],
                }),
              },
              {
                translateY: beat.interpolate({
                  inputRange: [0, 0.5, 1],
                  outputRange: [0, -2.5, 0],
                }),
              },
              {
                rotate: bike.interpolate({
                  inputRange: [0, 1, 1.12, 2],
                  outputRange: ["0deg", "0deg", "-15deg", "-6deg"],
                  extrapolate: "clamp",
                }),
              },
            ],
          },
        ]}
      >
        <Vehicle kind="Bike" w={184} paint="white" />
      </Animated.View>
    </View>
  );
}
const a = StyleSheet.create({
  sun: { position: "absolute", left: "50%" },
  row: { position: "absolute", left: 0, flexDirection: "row" },
  road: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: ink,
    overflow: "hidden",
  },
  dash: {
    width: dash / 2,
    height: 4,
    borderRadius: 2,
    backgroundColor: "white",
  },
  gust: {
    position: "absolute",
    left: 0,
    height: 4,
    borderRadius: 2,
    backgroundColor: ink,
  },
});
