import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  ImageSourcePropType,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { StatusBar } from "expo-status-bar";
import { logo, saffron } from "./Art";
import { useReducedMotion } from "./Motion";
import night from "../assets/earth-night.webp";
import dawn from "../assets/earth-dawn.webp";
import day from "../assets/earth-day.webp";

const earth = [night, dawn, day] as unknown as ImageSourcePropType[];
const useNativeDriver = Platform.OS !== "web";
const W = 200,
  SCALE = W / 901,
  H = 510 * SCALE;
/** Where the y ends at the top and at the bottom */
const TOP = (519 - 406) * SCALE,
  BOTTOM = (905 - 406) * SCALE;
const { Value, timing } = Animated;

const Letters = ({ d, fill }: { d: string; fill: string }) => (
  <Svg width={W} height={H} viewBox="177 406 901 510">
    <Path d={d} fill={fill} fillRule="evenodd" />
  </Svg>
);

/** The start of the app: the earth wakes up from night to day while the y of the logo fills up */
export function Launch({
  ready,
  now,
  done,
}: {
  ready: boolean;
  /** A ride request is waiting and cannot wait for the show */
  now: boolean;
  done: () => void;
}) {
  const still = useReducedMotion();
  const t = useRef(new Value(0)).current;
  const out = useRef(new Value(1)).current;
  const [played, end] = useState(false);
  const [waited, go] = useState(false);
  const [late, giveUp] = useState(false);
  const run = ready || waited;
  useEffect(() => {
    const timers = [
      setTimeout(() => go(true), 500),
      // Behind this is a screen that explains what is wrong
      setTimeout(() => giveUp(true), 5000),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);
  // Loading the first screen keeps the phone busy, so the show starts after it and runs smoothly
  useEffect(() => {
    if (!run) return;
    const show = timing(t, {
      toValue: 1,
      duration: 1700,
      easing: Easing.linear,
      useNativeDriver,
    });
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() =>
        show.start(({ finished }) => finished && end(true)),
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      show.stop();
    };
  }, [run]);
  const leaving = late || now || (ready && played);
  useEffect(() => {
    if (!leaving) return;
    timing(out, {
      toValue: 0,
      duration: now ? 120 : 320,
      useNativeDriver,
    }).start(() => done());
  }, [leaving]);
  const on = (inputRange: number[], outputRange: number[]) =>
    t.interpolate({
      inputRange,
      outputRange,
      easing: Easing.inOut(Easing.quad),
      extrapolate: "clamp",
    });
  const fill = [0.18, 0.92];
  return (
    <Animated.View
      accessible
      accessibilityLabel="Rydkro is starting"
      pointerEvents={leaving ? "none" : "auto"}
      // Else Android fades every layer alone and they shine through each other
      needsOffscreenAlphaCompositing
      style={[
        StyleSheet.absoluteFill,
        {
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          backgroundColor: "black",
          opacity: out,
        },
      ]}
    >
      <StatusBar style="light" />
      <Animated.View
        style={[
          look.earth,
          still ? null : { transform: [{ translateY: on([0, 1], [46, 0]) }] },
        ]}
      >
        {earth.map((source, i) => (
          <Animated.Image
            key={i}
            source={source}
            fadeDuration={0}
            style={[
              look.picture,
              {
                opacity: on(
                  [
                    [0, 0.2],
                    [0.12, 0.6],
                    [0.45, 1],
                  ][i]!,
                  [0, 1],
                ),
              },
            ]}
          />
        ))}
      </Animated.View>
      <Animated.View
        style={{ width: W, height: H, opacity: on([0, 0.2], [0, 1]) }}
      >
        <Letters d={logo.R + logo.d} fill="#fff" />
        <View style={StyleSheet.absoluteFill}>
          <Letters d={logo.y} fill="#34343A" />
        </View>
        {/* A window that rises over the coloured y, which stays in its place */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              overflow: "hidden",
              transform: [{ translateY: on(fill, [BOTTOM, TOP]) }],
            },
          ]}
        >
          <Animated.View
            style={{ transform: [{ translateY: on(fill, [-BOTTOM, -TOP]) }] }}
          >
            <Letters d={logo.y} fill={saffron} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}
const look = StyleSheet.create({
  earth: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    aspectRatio: 1.2,
  },
  picture: { width: "100%", height: "100%", position: "absolute" },
});
