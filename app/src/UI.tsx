import React, { ReactNode, useEffect, useRef, useState } from "react";
import {
  Text,
  Keyboard,
  KeyboardAvoidingView,
  TextInput,
  TextInputInstance,
  TextInputProps,
  Pressable,
  View,
  ViewStyle,
  TextStyle,
  StyleSheet,
  Platform,
  Animated,
  ActivityIndicator,
} from "react-native";
import { ArrowRight, ChevronRight, Icon as IconType } from "./Icons";
import { Mark, ink, saffron, muted, border, red } from "./Art";
import { Rise, jolt, spring } from "./Motion";
export function T({
  children,
  n = 14,
  c = ink,
  b = 600,
  style,
  lines,
  on,
}: {
  children?: ReactNode;
  n?: number;
  c?: string;
  b?: number;
  style?: TextStyle;
  lines?: number;
  on?: () => void;
}) {
  return (
    <Text
      numberOfLines={lines}
      onPress={on}
      accessibilityRole={on && "link"}
      style={[
        {
          fontFamily: b >= 800 ? "Heavy" : b >= 700 ? "Bold" : "Medium",
          fontSize: n,
          color: c,
          letterSpacing: n >= 22 ? -0.8 : n >= 16 ? -0.36 : 0,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
/** Lifts a screen above the keyboard. Android draws edge to edge, so it no longer resizes by itself. */
export function Avoid({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = [
      Keyboard.addListener("keyboardDidShow", () => setOpen(true)),
      Keyboard.addListener("keyboardDidHide", () => setOpen(false)),
    ];
    return () => on.forEach((v) => v.remove());
  }, []);
  return (
    <KeyboardAvoidingView
      style={s.wrap}
      behavior="padding"
      // Android would keep a gap as tall as the system bars after the keyboard closes
      enabled={open || Platform.OS !== "android"}
    >
      {children}
    </KeyboardAvoidingView>
  );
}
/** Keeps a crash in one screen from closing the app in the middle of a trip */
export class Guard extends React.Component<
  { children: ReactNode },
  { broken: boolean }
> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <View style={[s.wrap, s.center, { gap: 16, padding: 26 }]}>
        <Mark size={64} />
        <T n={22} b={800}>
          Something went wrong
        </T>
        <T c={muted}>Your trip and payments are safe. Open the app again.</T>
        <Btn title="Reopen" on={() => this.setState({ broken: false })} />
      </View>
    );
  }
}
export function Row({
  children,
  style,
  g = 10,
}: {
  children: ReactNode;
  style?: ViewStyle;
  g?: number;
}) {
  return (
    <View
      style={[{ flexDirection: "row", alignItems: "center", gap: g }, style]}
    >
      {children}
    </View>
  );
}
export function Btn({
  title,
  on,
  soft = false,
  arrow = false,
  danger = false,
  disabled = false,
  small = false,
  loading = false,
}: {
  title: string;
  on: () => void;
  soft?: boolean;
  arrow?: boolean;
  danger?: boolean;
  disabled?: boolean;
  small?: boolean;
  loading?: boolean;
}) {
  const size = useRef(new Animated.Value(1)).current;
  const main = disabled ? border : danger ? red : saffron,
    filled = !soft && !disabled;
  const color = disabled ? muted : !soft ? "white" : danger ? red : ink;
  return (
    <Animated.View style={{ transform: [{ scale: size }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ busy: loading }}
        disabled={disabled || loading}
        onPress={on}
        onPressIn={() => spring(size, 0.95)}
        onPressOut={() => spring(size, 1)}
        style={[
          s.btn,
          {
            minHeight: small ? 41 : 53,
            backgroundColor: filled ? main : "white",
            borderColor: main,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={color} />
        ) : (
          <>
            <T n={small ? 13 : 16} b={800} c={color}>
              {title}
            </T>
            {arrow && (
              <ArrowRight
                size={20}
                color={color}
                style={{ position: "absolute", right: 21 }}
              />
            )}
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}
/** autoFocus alone leaves Android's keyboard closed when the field before it has just gone */
function useOpen(open: boolean) {
  const ref = useRef<TextInputInstance>(null);
  useEffect(() => {
    if (!open) return;
    const wait = setTimeout(() => ref.current?.focus(), 300);
    return () => clearTimeout(wait);
  }, []);
  return ref;
}
export function Field({ autoFocus, ...p }: TextInputProps) {
  const [focus, set] = useState(false);
  return (
    <TextInput
      ref={useOpen(!!autoFocus)}
      placeholderTextColor={muted}
      selectionColor={saffron}
      onFocus={() => set(true)}
      onBlur={() => set(false)}
      {...p}
      style={[s.input, focus && { borderColor: saffron }, p.style]}
    />
  );
}
const gap = 8;
export function Otp({
  value,
  on,
  wrong,
}: {
  value: string;
  on: (v: string) => void;
  wrong: boolean;
}) {
  const [focus, set] = useState(false),
    [cell, size] = useState(0);
  const ring = useRef(new Animated.Value(0)).current,
    shake = useRef(new Animated.Value(0)).current;
  useEffect(
    () => spring(ring, value.length * (cell + gap)),
    [value.length, cell],
  );
  useEffect(() => {
    if (wrong) jolt(shake);
  }, [wrong]);
  return (
    <Animated.View
      onLayout={(e) => size((e.nativeEvent.layout.width - 5 * gap) / 6)}
      style={{ transform: [{ translateX: shake }] }}
    >
      <Row g={gap}>
        {Array.from({ length: 6 }, (_, i) => (
          <View
            key={i}
            style={[
              s.digit,
              s.center,
              { flex: 1 },
              !!value[i] && { backgroundColor: saffron, borderColor: saffron },
              wrong && { borderColor: red },
            ]}
          >
            {!!value[i] && (
              <Rise pop>
                <T n={25} b={800} c="white">
                  {value[i]}
                </T>
              </Rise>
            )}
          </View>
        ))}
      </Row>
      {focus && value.length < 6 && (
        <Animated.View
          style={[
            s.digit,
            s.ring,
            { width: cell, transform: [{ translateX: ring }] },
          ]}
        />
      )}
      {/* One real input over the boxes keeps paste and SMS autofill working */}
      <TextInput
        ref={useOpen(true)}
        accessibilityLabel="6-digit code"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        keyboardType="number-pad"
        maxLength={6}
        value={value}
        onChangeText={(v) => on(v.replace(/\D/g, ""))}
        onFocus={() => set(true)}
        onBlur={() => set(false)}
        caretHidden
        // Android ignores a transparent text color, and iOS ignores touches below 1% opacity
        style={[StyleSheet.absoluteFill, { opacity: 0.02 }]}
      />
    </Animated.View>
  );
}
export function Item({
  icon: Icon,
  title,
  sub,
  on,
}: {
  icon: IconType;
  title: string;
  sub?: string;
  on: () => void;
}) {
  return (
    <Pressable
      onPress={on}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <Row style={{ paddingVertical: 9 }}>
        <View style={s.tile}>
          <Icon color={ink} size={18} />
        </View>
        <View style={s.fill}>
          <T lines={1} b={800} n={15}>
            {title}
          </T>
          {sub && (
            <T n={12} c={muted} lines={2}>
              {sub}
            </T>
          )}
        </View>
        <ChevronRight size={17} color={muted} />
      </Row>
    </Pressable>
  );
}
const shade = "0 3px 12px #00000010";
export const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  wrap: { backgroundColor: "white", flex: 1 },
  pad: { padding: 20, gap: 14 },
  card: {
    padding: 16,
    borderRadius: 22,
    borderColor: border,
    borderWidth: 1,
    backgroundColor: "white",
    boxShadow: shade,
    gap: 9,
  },
  picked: { borderColor: saffron, borderWidth: 2 },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "white",
    borderColor: border,
    borderWidth: 1,
    boxShadow: shade,
  },
  btn: {
    borderRadius: 40,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 17,
    flexDirection: "row",
  },
  input: {
    borderRadius: 17,
    backgroundColor: "white",
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: ink,
    fontFamily: "Bold",
    fontSize: 16,
    minHeight: 54,
    borderWidth: 2,
    borderColor: border,
  },
  digit: {
    height: 60,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: border,
    backgroundColor: "white",
  },
  ring: {
    position: "absolute",
    borderWidth: 3,
    borderColor: ink,
    backgroundColor: "transparent",
  },
  tab: { borderRadius: 16, paddingHorizontal: 17, paddingVertical: 4 },
  line: { height: 1, backgroundColor: border },
  spread: { justifyContent: "space-between" },
  glass: {
    // Android can't blur a live Google map, so phones get a denser panel
    ...(Platform.OS === "web"
      ? { backgroundColor: "#ffffff8c", backdropFilter: "blur(14px)" }
      : { backgroundColor: "#ffffffe0" }),
    borderRadius: 40,
    paddingHorizontal: 14,
    minHeight: 43,
    alignItems: "center",
    justifyContent: "center",
    borderColor: "white",
    borderWidth: 1,
    boxShadow: "0 4px 16px #00000024",
  },
  pill: {
    backgroundColor: "white",
    borderColor: saffron,
    borderWidth: 2,
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderRadius: 40,
  },
  meta: { letterSpacing: 1.3, textTransform: "uppercase" },
  sheet: {
    backgroundColor: "white",
    borderTopLeftRadius: 31,
    borderTopRightRadius: 31,
    marginTop: -27,
    boxShadow: "0 -4px 22px #00000014",
    overflow: "hidden",
  },
  handle: {
    alignSelf: "center",
    borderRadius: 4,
    width: 38,
    height: 4,
    backgroundColor: border,
    marginTop: 10,
    marginBottom: 5,
  },
  tiny: { height: 8, width: 8, borderRadius: 8 },
  section: { gap: 12, paddingHorizontal: 19, paddingTop: 9, paddingBottom: 16 },
});
