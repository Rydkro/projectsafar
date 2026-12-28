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
  BackHandler,
  Easing,
  ActivityIndicator,
  PanResponder,
  ScrollView,
} from "react-native";
import { ArrowRight, ChevronRight, X, Icon as IconType } from "./Icons";
import {
  Mark,
  ink,
  saffron,
  muted,
  border,
  red,
  primary,
  surface,
  edge,
  green,
} from "./Art";
import { Rise, jolt, spring, useReducedMotion } from "./Motion";
export function T({
  children,
  n = 14,
  c = ink,
  b = 600,
  style,
  lines,
  on,
  selectable,
}: {
  children?: ReactNode;
  n?: number;
  c?: string;
  b?: number;
  style?: TextStyle;
  lines?: number;
  on?: () => void;
  selectable?: boolean;
}) {
  return (
    <Text
      selectable={selectable}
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
/** Solid saffron for the one thing to do next, `soft` for everything beside it */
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
  const press = useRef(new Animated.Value(0)).current;
  const quiet = soft || disabled;
  const color = disabled ? muted : soft ? (danger ? red : ink) : "white";
  return (
    <Animated.View
      style={{
        transform: [
          {
            scale: press.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0.972],
            }),
          },
        ],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ busy: loading, disabled: disabled || loading }}
        disabled={disabled || loading}
        onPress={on}
        onPressIn={() => spring(press, 1)}
        onPressOut={() => spring(press, 0)}
        style={[
          s.btn,
          {
            minHeight: small ? 44 : 58,
            backgroundColor: quiet ? surface : danger ? red : primary,
            borderColor: quiet ? edge : danger ? red : primary,
            paddingHorizontal: arrow ? 58 : 18,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={color} />
        ) : (
          <>
            <T
              n={small ? 14 : 17}
              b={800}
              c={color}
              style={{ textAlign: "center", flexShrink: 1 }}
            >
              {title}
            </T>
            {arrow && (
              <Animated.View
                style={[
                  s.knob,
                  {
                    transform: [
                      {
                        translateX: press.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, 4],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <ArrowRight size={20} color={quiet ? color : primary} />
              </Animated.View>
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
      style={[
        s.input,
        focus && { borderColor: primary, backgroundColor: "white" },
        p.style,
      ]}
    />
  );
}
const gap = 8;
/** One box for each digit. `light` stands on white and waits for a tap */
export function Otp({
  value,
  on,
  wrong = false,
  n = 6,
  light = false,
  label = "6-digit code",
}: {
  value: string;
  on: (v: string) => void;
  wrong?: boolean;
  n?: number;
  light?: boolean;
  label?: string;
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
      onLayout={(e) => size((e.nativeEvent.layout.width - (n - 1) * gap) / n)}
      style={{ transform: [{ translateX: shake }] }}
    >
      <Row g={gap}>
        {Array.from({ length: n }, (_, i) => (
          <View
            key={i}
            style={[
              s.digit,
              s.center,
              s.fill,
              light
                ? { backgroundColor: surface, borderColor: edge }
                : { backgroundColor: "#090D235E", borderColor: "#FFFFFF42" },
              !!value[i] &&
                !light && {
                  backgroundColor: "#FFFFFF20",
                  borderColor: "#FFFFFF88",
                },
              wrong && { borderColor: red },
            ]}
          >
            {!!value[i] && (
              <Rise pop>
                <T n={24} b={800} c={light ? ink : "white"}>
                  {value[i]}
                </T>
              </Rise>
            )}
          </View>
        ))}
      </Row>
      {focus && value.length < n && (
        <Animated.View
          style={[
            s.digit,
            s.ring,
            light && { borderColor: primary },
            { width: cell, transform: [{ translateX: ring }] },
          ]}
        />
      )}
      {/* One real input over the boxes keeps paste and SMS autofill working */}
      <TextInput
        ref={useOpen(!light)}
        accessibilityLabel={label}
        autoComplete={light ? "off" : "sms-otp"}
        textContentType={light ? "none" : "oneTimeCode"}
        keyboardType="number-pad"
        maxLength={n}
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
/** A round button with a sign on it. `float` for those on the map */
export function Round({
  icon: Icon,
  label,
  on,
  float = false,
  color = ink,
  size = 20,
  children,
}: {
  icon: IconType;
  label: string;
  on: () => void;
  float?: boolean;
  color?: string;
  size?: number;
  children?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={on}
      hitSlop={3}
      style={({ pressed }) => [
        s.tile,
        float && s.float,
        pressed && { transform: [{ scale: 0.92 }] },
      ]}
    >
      <Icon size={size} color={color} />
      {children}
    </Pressable>
  );
}
export function Item({
  icon: Icon,
  title,
  sub,
  on,
  danger,
  selected,
}: {
  icon: IconType;
  title: string;
  sub?: string;
  danger?: boolean;
  selected?: boolean;
  on: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={selected === undefined ? "button" : "radio"}
      accessibilityState={{ checked: selected }}
      onPress={on}
      style={({ pressed }) => ({
        transform: [{ scale: pressed ? 0.98 : 1 }],
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Row style={{ paddingVertical: 10 }} g={14}>
        <View
          style={[s.icon, { backgroundColor: selected ? primary : surface }]}
        >
          <Icon color={selected ? "white" : danger ? red : ink} size={21} />
        </View>
        <View style={s.fill}>
          <T lines={2} b={700} n={16} c={danger ? red : ink}>
            {title}
          </T>
          {sub && (
            <T n={13} c={muted} lines={2} style={{ marginTop: 2 }}>
              {sub}
            </T>
          )}
        </View>
        {selected === undefined ? (
          <ChevronRight size={17} color={muted} />
        ) : (
          <Radio selected={selected} />
        )}
      </Row>
    </Pressable>
  );
}
export function Radio({ selected }: { selected: boolean }) {
  return (
    <View
      style={[
        s.center,
        {
          width: 23,
          height: 23,
          borderRadius: 12,
          borderWidth: selected ? 7 : 2,
          borderColor: selected ? primary : "#A4ACB6",
        },
      ]}
    />
  );
}
export function Empty({
  icon: Icon,
  title,
  hint,
}: {
  icon: IconType;
  title: string;
  hint: string;
}) {
  return (
    <View
      style={[s.center, { paddingHorizontal: 16, paddingVertical: 44, gap: 9 }]}
    >
      <View
        style={[
          s.center,
          {
            width: 72,
            height: 72,
            borderRadius: 36,
            backgroundColor: primary,
            marginBottom: 8,
          },
        ]}
      >
        <Icon size={31} color="white" />
      </View>
      <T n={19} b={800} style={{ textAlign: "center" }}>
        {title}
      </T>
      <T
        c={muted}
        style={{ textAlign: "center", lineHeight: 21, maxWidth: 260 }}
      >
        {hint}
      </T>
    </View>
  );
}
/** A grey block with a moving shine, in the shape of what is still loading */
export function Shimmer({
  h = 16,
  w = "100%",
  r = 8,
}: {
  h?: number;
  w?: number | `${number}%`;
  r?: number;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const still = useReducedMotion();
  const [width, size] = useState(0);
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: 1,
        duration: 1150,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [still, x]);
  return (
    <View
      onLayout={(e) => size(e.nativeEvent.layout.width)}
      style={{
        height: h,
        width: w,
        borderRadius: r,
        backgroundColor: border,
        overflow: "hidden",
      }}
    >
      {!still && !!width && (
        <Animated.View
          style={{
            height: h,
            width: width * 0.45,
            backgroundColor: "white",
            opacity: 0.65,
            transform: [
              {
                translateX: x.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-width * 0.5, width * 1.05],
                }),
              },
              { skewX: "-18deg" },
            ],
          }}
        />
      )}
    </View>
  );
}
export function LoadingRows({ n = 3 }: { n?: number }) {
  return (
    <View accessible accessibilityLabel="Loading" style={{ gap: 18 }}>
      {Array.from({ length: n }, (_, i) => (
        <Row key={i} g={13}>
          <Shimmer h={42} w={42} r={13} />
          <View style={[s.fill, { gap: 8 }]}>
            <Shimmer w={i % 2 ? "55%" : "72%"} />
            <Shimmer h={12} w="38%" />
          </View>
        </Row>
      ))}
    </View>
  );
}
/** Home as it is about to look, for the first load */
export function LoadingHome({ top }: { top: number }) {
  return (
    <View style={s.wrap} accessible accessibilityLabel="Loading">
      <View style={[s.fill, { backgroundColor: surface, padding: 16 }]}>
        <Row style={{ ...s.spread, marginTop: top }}>
          <Shimmer h={46} w={132} r={24} />
          <Row g={8}>
            <Shimmer h={46} w={46} r={23} />
            <Shimmer h={46} w={46} r={23} />
          </Row>
        </Row>
      </View>
      <View style={[s.sheet, { padding: 20, gap: 20 }]}>
        <Shimmer h={54} r={27} />
        <Shimmer h={128} r={24} />
        <Shimmer h={44} w="80%" r={22} />
        <Shimmer h={44} w="60%" r={22} />
      </View>
    </View>
  );
}
export function StopDot({
  pickup,
  between = false,
}: {
  pickup: boolean;
  between?: boolean;
}) {
  return (
    <View
      style={[
        s.center,
        {
          width: 14,
          height: 14,
          borderRadius: pickup ? 8 : 4,
          backgroundColor: between ? ink : pickup ? green : primary,
        },
      ]}
    >
      <View
        style={{
          width: 5,
          height: 5,
          borderRadius: pickup ? 4 : 1,
          backgroundColor: "white",
        }}
      />
    </View>
  );
}
/** Slides up over the screen. Its cross, a tap beside it or a pull down closes it */
export function Popup({
  id,
  title,
  top,
  bottom,
  shut,
  children,
}: {
  /** What is open, empty for nothing */
  id: string;
  title: string;
  top: number;
  bottom: number;
  shut: () => void;
  children?: ReactNode;
}) {
  const open = useRef(new Animated.Value(0)).current,
    pull = useRef(new Animated.Value(0)).current;
  const [height, size] = useState(700),
    [shown, show] = useState(false);
  const still = useReducedMotion();
  // What it showed stays in it while it slides away
  const last = useRef({ id, title, children });
  if (id) last.current = { id, title, children };
  const close = useRef(shut);
  close.current = shut;
  useEffect(() => {
    if (id) {
      show(true);
      pull.setValue(0);
      spring(open, 1);
      return;
    }
    const away = Animated.timing(open, {
      toValue: 0,
      duration: still ? 0 : 190,
      easing: Easing.in(Easing.quad),
      useNativeDriver: Platform.OS !== "web",
    });
    away.start(({ finished }) => finished && show(false));
    return () => away.stop();
  }, [!!id]);
  const [hand] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        g.dy > 5 && g.dy > Math.abs(g.dx) * 1.5,
      onPanResponderMove: (_, g) => pull.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 90 || g.vy > 0.8) close.current();
        spring(pull, 0);
      },
      onPanResponderTerminate: () => spring(pull, 0),
    }),
  );
  if (!id && !shown) return null;
  const now = last.current;
  return (
    <View
      accessibilityViewIsModal
      pointerEvents={id ? "auto" : "none"}
      style={[StyleSheet.absoluteFill, { justifyContent: "flex-end" }]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "#10151D99", opacity: open },
        ]}
      >
        <Pressable accessible={false} style={s.fill} onPress={shut} />
      </Animated.View>
      <Animated.View
        onLayout={(e) => size(e.nativeEvent.layout.height)}
        style={{
          ...s.sheet,
          marginTop: top + 40,
          paddingBottom: bottom,
          flexShrink: 1,
          transform: [
            {
              translateY: Animated.add(
                pull,
                open.interpolate({
                  inputRange: [0, 1],
                  outputRange: [height, 0],
                }),
              ),
            },
          ],
        }}
      >
        <View {...hand.panHandlers}>
          <View style={s.handle} />
          <Row style={{ paddingHorizontal: 20, paddingTop: 6 }}>
            <T b={800} n={24} style={s.fill}>
              {now.title}
            </T>
            <Round icon={X} label="Close" on={shut} size={18} />
          </Row>
        </View>
        <ScrollView
          key={now.id}
          style={{ flexGrow: 0 }}
          contentContainerStyle={[s.pad, { gap: 14 }]}
          keyboardShouldPersistTaps="handled"
        >
          {now.children}
        </ScrollView>
      </Animated.View>
    </View>
  );
}
/** The box over the map: `head` is always in sight, and it slides up to show the whole list */
export function Drawer({
  top,
  peek,
  head,
  rows,
}: {
  top: number;
  /** How many rows show before it is pulled up */
  peek: number;
  head: ReactNode;
  rows: ReactNode[];
}) {
  // 0 down, 1 up
  const at = useRef(new Animated.Value(0)).current;
  const [up, lift] = useState(false);
  const [room, setRoom] = useState(0),
    [full, setFull] = useState(0),
    [fixed, setFixed] = useState(0),
    [row, setRow] = useState(0),
    [list, setList] = useState(0);
  const low = Math.min(
    rows.length > peek ? fixed + row * peek : full,
    room * 0.7,
  );
  const way = full - low;
  const now = useRef({ way, up, from: 0 });
  now.current.way = way;
  function move(to: boolean, speed = 0) {
    now.current.up = to;
    lift(to);
    spring(at, to ? 1 : 0, 0, speed);
  }
  useEffect(() => {
    if (!up || Platform.OS !== "android") return;
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      move(false);
      return true;
    });
    return () => h.remove();
  }, [up]);
  const [hand] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) =>
        now.current.way > 1 &&
        Math.abs(g.dy) > 6 &&
        Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderGrant: () => {
        now.current.from = now.current.up ? 1 : 0;
        at.stopAnimation((v) => (now.current.from = v));
      },
      onPanResponderMove: (_, g) =>
        at.setValue(
          Math.min(1, Math.max(0, now.current.from - g.dy / now.current.way)),
        ),
      onPanResponderRelease: (_, g) => {
        const to = now.current.from - g.dy / now.current.way;
        move(
          Math.abs(g.vy) > 0.3 ? g.vy < 0 : to > 0.5,
          (-g.vy * 1000) / now.current.way,
        );
      },
      onPanResponderTerminate: () => move(now.current.up),
    }),
  );
  // On a small screen the list itself moves, so only the part above it pulls the box down
  const scrolls = up && full - fixed < list - 1;
  return (
    <>
      <View style={{ height: Math.max(0, (low || 330) - 30) }} />
      <Animated.View
        onLayout={(e) => setRoom(e.nativeEvent.layout.height)}
        pointerEvents={up ? "auto" : "none"}
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "#10151D99", opacity: at },
        ]}
      >
        <Pressable
          accessible={false}
          style={s.fill}
          onPress={() => move(false)}
        />
      </Animated.View>
      <Animated.View
        testID="drawer"
        onLayout={(e) => setFull(e.nativeEvent.layout.height)}
        style={[
          s.sheet,
          {
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            maxHeight: room ? room - top - 14 : undefined,
            opacity: full && fixed ? 1 : 0,
            transform: [
              {
                translateY: at.interpolate({
                  inputRange: [0, 1],
                  outputRange: [way, 0],
                  extrapolate: "clamp",
                }),
              },
            ],
          },
        ]}
      >
        <View
          {...hand.panHandlers}
          onLayout={(e) => setFixed(e.nativeEvent.layout.height)}
        >
          {way > 1 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={up ? "Show less" : "Show all recent places"}
              accessibilityState={{ expanded: up }}
              hitSlop={8}
              onPress={() => move(!up)}
            >
              <View style={s.handle} />
            </Pressable>
          )}
          {head}
        </View>
        {!!rows.length && (
          <View
            {...(scrolls ? undefined : hand.panHandlers)}
            style={{ flexShrink: 1 }}
          >
            <ScrollView
              scrollEnabled={scrolls}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingHorizontal: 18,
                paddingBottom: 6,
              }}
              onContentSizeChange={(_, h) => setList(h)}
            >
              {rows.map((x, i) => (
                <View
                  key={i}
                  onLayout={
                    i ? undefined : (e) => setRow(e.nativeEvent.layout.height)
                  }
                >
                  {x}
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </Animated.View>
    </>
  );
}
export const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  wrap: { backgroundColor: "white", flex: 1 },
  pad: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 26 },
  card: {
    padding: 18,
    borderRadius: 24,
    borderColor: edge,
    borderWidth: 1.5,
    backgroundColor: "white",
    gap: 10,
  },
  picked: { borderColor: primary, borderWidth: 2.5 },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: surface,
  },
  tile: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: surface,
  },
  btn: {
    borderRadius: 29,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    flexDirection: "row",
  },
  knob: {
    position: "absolute",
    right: 5.5,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "white",
  },
  input: {
    borderRadius: 18,
    backgroundColor: surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    color: ink,
    fontFamily: "Bold",
    fontSize: 16,
    minHeight: 58,
    borderWidth: 2,
    borderColor: edge,
    outlineWidth: 0,
  },
  digit: {
    height: 58,
    borderRadius: 16,
    borderWidth: 2,
  },
  ring: {
    position: "absolute",
    borderWidth: 2.5,
    borderColor: saffron,
    backgroundColor: "transparent",
  },
  line: { height: 1, backgroundColor: border },
  spread: { justifyContent: "space-between" },
  float: {
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: edge,
    boxShadow: "0 4px 14px #17213129",
  },
  glass: {
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: edge,
    borderRadius: 24,
    paddingHorizontal: 15,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 4px 14px #17213129",
  },
  pill: {
    backgroundColor: surface,
    borderWidth: 1.5,
    borderColor: edge,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 24,
  },
  sheet: {
    backgroundColor: "white",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    marginTop: -30,
    boxShadow: "0 -6px 26px #1721311c",
    overflow: "hidden",
  },
  handle: {
    alignSelf: "center",
    borderRadius: 4,
    width: 38,
    height: 5,
    backgroundColor: edge,
    marginTop: 11,
    marginBottom: 6,
  },
  tiny: { height: 9, width: 9, borderRadius: 9 },
  section: { gap: 14, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 8 },
  listRow: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: border,
    gap: 5,
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 12,
    backgroundColor: "white",
  },
});
