import React, { ReactNode, useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  View,
  ViewStyle,
} from "react-native";
import { primary, surface } from "./Art";
const useNativeDriver = Platform.OS !== "web";
// Phones set to reduce motion get every screen in its finished state
let still = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => (still = v));
AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => (still = v));
export function useReducedMotion() {
  const [reduce, setReduce] = React.useState(still);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      if (active) setReduce(v);
    });
    const event = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduce,
    );
    return () => {
      active = false;
      event.remove();
    };
  }, []);
  return reduce;
}
export function spring(
  v: Animated.Value,
  toValue: number,
  delay = 0,
  velocity = 0,
) {
  if (still) v.setValue(toValue);
  else
    Animated.spring(v, {
      toValue,
      delay,
      velocity,
      stiffness: 320,
      damping: 30,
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
  immediate = false,
  from = 12,
  style,
  children,
}: {
  i?: number;
  pop?: boolean;
  immediate?: boolean;
  /** How far below it starts */
  from?: number;
  style?: ViewStyle;
  children: ReactNode;
}) {
  const v = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) {
      v.setValue(1);
      return;
    }
    const anim = Animated.timing(v, {
      toValue: 1,
      duration: pop ? 160 : 230,
      delay: i * 42,
      easing: Easing.out(Easing.cubic),
      useNativeDriver,
    });
    anim.start();
    return () => anim.stop();
  }, [v, pop, i]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: immediate
            ? 1
            : v.interpolate({
                inputRange: [0, 0.6],
                outputRange: [0, 1],
                extrapolate: "clamp",
              }),
          transform: pop
            ? [
                {
                  scale: v.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.9, 1],
                  }),
                },
              ]
            : [
                {
                  translateY: v.interpolate({
                    inputRange: [0, 1],
                    outputRange: [immediate ? 7 : from, 0],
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
/** A number that glides to each new value */
export function useGlide(to: number) {
  const v = useRef(new Animated.Value(to)).current;
  useEffect(() => spring(v, to), [v, to]);
  return v;
}
/** The seconds left, running out without steps */
export function Drain({ left, of }: { left: number; of: number }) {
  const v = useRef(new Animated.Value(0)).current;
  const [w, size] = React.useState(0);
  // Moves by itself after the start, so only another deadline starts it again
  const end = React.useRef(0);
  const fresh = Math.abs(end.current - (Date.now() / 1000 + left)) > 3;
  if (fresh) end.current = Date.now() / 1000 + left;
  useEffect(() => {
    v.setValue(Math.min(1, left / of));
    if (still) return;
    const run = Animated.timing(v, {
      toValue: 0,
      duration: left * 1000,
      easing: Easing.linear,
      useNativeDriver,
      isInteraction: false,
    });
    run.start();
    return () => run.stop();
  }, [v, end.current, still ? left : 0]);
  return (
    <View
      onLayout={(e) => size(e.nativeEvent.layout.width)}
      style={{ height: 5, backgroundColor: surface, overflow: "hidden" }}
    >
      <Animated.View
        style={{
          height: 5,
          backgroundColor: primary,
          transform: [
            {
              translateX: v.interpolate({
                inputRange: [0, 1],
                outputRange: [-w, 0],
              }),
            },
          ],
        }}
      />
    </View>
  );
}
const exit = 480;
export const away = () =>
  new Promise<void>((done) => setTimeout(done, still ? 0 : exit));
