import React, { useEffect, useRef, useState, memo } from "react";
import {
  AccessibilityInfo,
  Animated,
  AppState,
  Easing,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";

function noise(index: number) {
  const v = Math.sin(index * 212.38 + 13.51) * 41251.18;
  return v - Math.floor(v);
}
const sky = Array.from({ length: 182 }, (_, i) => ({
  x: noise(i * 3) * 464 - 32,
  y: noise(i * 3 + 1) * 485 - 26,
  light: noise(i * 3 + 2),
}));
const Stars = memo(function Stars({ bright = false }: { bright?: boolean }) {
  return (
    <Svg
      height="100%"
      width="100%"
      viewBox="0 0 400 840"
      preserveAspectRatio="none"
    >
      {sky.map(
        ({ x, y, light }, i) =>
          light > 0.79 === bright && (
            // Never opacity on G: Android then draws a whole screen for each star
            <G key={i}>
              {light > 0.965 && (
                <Path
                  d={`M${x - 3.6} ${y} q3.5 0 3.6 -5 q0.1 5 3.6 5 q-3.5 0 -3.6 5 q-0.1 -5 -3.6 -5`}
                  fill="#FFEDCF"
                  fillOpacity={0.28 + light * 0.71}
                />
              )}
              <Circle
                cx={x}
                cy={y}
                r={0.34 + 0.78 * light * light}
                fill={i % 4 ? "white" : "#BCBEFF"}
                fillOpacity={0.28 + light * 0.71}
              />
            </G>
          ),
      )}
    </Svg>
  );
});

const Horizon = memo(function Horizon() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 400 840"
      preserveAspectRatio="none"
    >
      <Defs>
        <RadialGradient id="halo" cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor="#FFE1AA" />
          <Stop offset="0.13" stopColor="#FFAB50" stopOpacity="0.95" />
          <Stop offset="0.36" stopColor="#FF6A2A" stopOpacity="0.58" />
          <Stop offset="0.72" stopColor="#F05146" stopOpacity="0.14" />
          <Stop offset="1" stopColor="#F05146" stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id="rim" cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0.78" stopColor="#090C1C" />
          <Stop offset="0.86" stopColor="#121531" />
          <Stop offset="0.928" stopColor="#37305E" />
          <Stop offset="0.949" stopColor="#865281" />
          <Stop offset="0.963" stopColor="#EA886C" />
          <Stop offset="0.973" stopColor="#FFD19C" />
          <Stop offset="0.976" stopColor="#FFF4CA" />
          <Stop offset="0.98" stopColor="#FC9861" stopOpacity="0.68" />
          <Stop offset="0.99" stopColor="#ED764E" stopOpacity="0.21" />
          <Stop offset="1" stopColor="#ED764E" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="dusk" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor="#131436" stopOpacity="0.34" />
          <Stop offset="0.37" stopColor="#151637" stopOpacity="0" />
          <Stop offset="1" stopColor="#0F1023" stopOpacity="0.64" />
        </LinearGradient>
        <LinearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.48" stopColor="#090B1A" stopOpacity="0" />
          <Stop offset="1" stopColor="#060813" stopOpacity="0.95" />
        </LinearGradient>
      </Defs>
      <Circle cx="308" cy="990" r="654" fill="url(#rim)" />
      <Circle cx="120" cy="380" r="142" fill="url(#halo)" />
      <Circle cx="120" cy="380" r="28" fill="url(#halo)" />
      <Rect width="400" height="840" fill="url(#dusk)" />
      <Rect width="400" height="840" fill="url(#shade)" />
    </Svg>
  );
});

export const Space = memo(function Space({
  leaving = false,
}: {
  leaving?: boolean;
}) {
  const { width } = useWindowDimensions();
  const [still, setStill] = useState(true);
  const [visible, setVisible] = useState(
    AppState.currentState !== "background",
  );
  const drift = useRef(new Animated.Value(0)).current;
  const trail = useRef(new Animated.Value(0)).current;
  const zoom = useRef(new Animated.Value(1)).current;
  const native = Platform.OS !== "web";
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted) setStill(value);
    });
    const motion = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setStill,
    );
    const state = AppState.addEventListener("change", (s) =>
      setVisible(s === "active"),
    );
    return () => {
      mounted = false;
      motion.remove();
      state.remove();
    };
  }, []);
  useEffect(() => {
    if (still || !visible) return;
    const move = (
      value: Animated.Value,
      toValue: number,
      duration: number,
      easing = Easing.inOut(Easing.sin),
    ) =>
      Animated.timing(value, {
        toValue,
        duration,
        easing,
        useNativeDriver: native,
        isInteraction: false,
      });
    const float = Animated.loop(
      Animated.sequence([move(drift, 1, 7200), move(drift, 0, 7200)]),
    );
    const comet = Animated.loop(move(trail, 1, 7200, Easing.linear));
    float.start();
    comet.start();
    return () => {
      float.stop();
      comet.stop();
    };
  }, [still, visible, drift, trail, native]);
  useEffect(() => {
    if (still) return;
    const a = Animated.timing(zoom, {
      toValue: leaving ? 1.16 : 1,
      duration: 440,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: native,
    });
    a.start();
    return () => a.stop();
  }, [leaving, zoom, native, still]);
  const mix = (a: number, b: number) =>
    drift.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          overflow: "hidden",
          backgroundColor: "#080A18",
          transform: [{ scale: zoom }],
        },
      ]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 400 840"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id="space" x1="0" y1="0" x2="0.3" y2="1">
            <Stop offset="0" stopColor="#040611" />
            <Stop offset="0.21" stopColor="#101434" />
            <Stop offset="0.38" stopColor="#393466" />
            <Stop offset="0.5" stopColor="#AD5775" />
            <Stop offset="0.75" stopColor="#10152A" />
          </LinearGradient>
          <RadialGradient id="cloud">
            <Stop offset="0" stopColor="#695CCF" stopOpacity="0.47" />
            <Stop offset="1" stopColor="#443D8E" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="400" height="840" fill="url(#space)" />
        <Circle cx="365" cy="183" r="223" fill="url(#cloud)" />
      </Svg>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            transform: [
              { translateX: mix(-3, 7) },
              { translateY: mix(1, -10) },
            ],
          },
        ]}
      >
        <Stars />
      </Animated.View>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: mix(0.95, 0.38),
            transform: [{ translateY: mix(3, -13) }],
          },
        ]}
      >
        <Stars bright />
      </Animated.View>
      {!still && (
        <Animated.View
          style={{
            position: "absolute",
            top: "10%",
            left: "66%",
            opacity: trail.interpolate({
              inputRange: [0, 0.08, 0.105, 0.19, 0.23, 1],
              outputRange: [0, 0, 1, 0.75, 0, 0],
            }),
            transform: [
              {
                translateX: trail.interpolate({
                  inputRange: [0.08, 0.23],
                  outputRange: [width * 0.36, -width * 0.5],
                  extrapolate: "clamp",
                }),
              },
              {
                translateY: trail.interpolate({
                  inputRange: [0.08, 0.23],
                  outputRange: [0, width * 0.42],
                  extrapolate: "clamp",
                }),
              },
              { rotate: "-26deg" },
            ],
          }}
        >
          <Svg width={108} height={5}>
            <Defs>
              <LinearGradient id="tail" x1="0" x2="1" y1="0" y2="0">
                <Stop offset="0" stopColor="#FFEBCD" />
                <Stop offset="1" stopColor="#D7CFED" stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Path d="M0 2.5L106 2.5" stroke="url(#tail)" strokeWidth="1.4" />
            <Circle cx={2} cy={2.5} r={1.6} fill="#fff" />
          </Svg>
        </Animated.View>
      )}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { transform: [{ translateY: mix(0, -7) }] },
        ]}
      >
        <Horizon />
      </Animated.View>
    </Animated.View>
  );
});

export function Glass({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        borderRadius: 30,
        backgroundColor: "rgba(25,28,49,0.60)",
        borderWidth: 1,
        borderColor: "#FFFFFF36",
        borderTopColor: "#FFFFFF62",
        overflow: "hidden",
        padding: 21,
        gap: 16,
      }}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="frost" x1="0" y1="0" x2="0.85" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.14" />
              <Stop offset="0.51" stopColor="#FFFFFF" stopOpacity="0.035" />
              <Stop offset="1" stopColor="#ADA6F2" stopOpacity="0.09" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#frost)" />
        </Svg>
      </View>
      {children}
    </View>
  );
}
