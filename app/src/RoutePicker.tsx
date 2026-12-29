import React, { ReactNode, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TextInputInstance,
  View,
} from "react-native";
import { Client, Point, places } from "./data";
import {
  ArrowUpDown,
  History,
  LocateFixed,
  MapPin,
  MapPinned,
  Plus,
  X,
} from "./Icons";
import { Btn, LoadingRows, StopDot, T, s } from "./UI";
import {
  accent,
  ink,
  muted,
  green,
  border,
  primary,
  red,
  surface,
  edge,
} from "./Art";
import { Rise } from "./Motion";
import PinMap from "./PinMap";

type Stops = (Point | undefined)[];
type Props = {
  client: Client;
  /** Pickup, up to two stops, destination */
  points: Stops;
  focus: number;
  recent: Point[];
  submit: (points: Point[]) => void;
  locate: (select: (p: Point) => void) => void;
  /** The top of the screen, with a place for one button on the right */
  head: (right?: ReactNode, leave?: () => void) => ReactNode;
  /** The words on the button that leads to the prices */
  next: string;
};
const most = 4;
const GAP = 16,
  TALL = 66,
  LOW = 44;

export default function RoutePicker({
  client,
  points,
  focus,
  recent,
  submit,
  locate,
  head,
  next: prices,
}: Props) {
  const [stops, setStops] = useState(points);
  const [active, edit] = useState(focus);
  const [editing, setEditing] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [short, setShort] = useState(false);
  const resultsView = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const input = useRef<TextInputInstance>(null);
  const requestFocus = useRef(!points[focus]);
  const [pinning, pin] = useState(false);
  const [query, search] = useState("");
  const [results, list] = useState<Point[]>([]);
  const [error, fail] = useState("");
  const [loading, wait] = useState(false);
  const [attempt, retry] = useState(0);
  const term = query.trim();
  const { demo, ask } = client;
  // Places near the pickup come first, or near the only point known
  const near = stops.find((p) => p);
  const suggestions = demo
    ? places.filter((p) =>
        (p.label + " " + p.address).toLowerCase().includes(term.toLowerCase()),
      )
    : term
      ? results
      : recent;
  const last = stops.length - 1;
  const title = (i: number) =>
    i === 0
      ? "Pickup"
      : i === last
        ? "Destination"
        : last === 2
          ? "Stop"
          : "Stop " + i;
  const same = stops.some(
    (p, i) => p && stops[i - 1]?.lat === p.lat && stops[i - 1]?.lng === p.lng,
  );
  const twin = (i: number) =>
    [stops[i - 1], stops[i + 1]].some(
      (p) => p?.lat === stops[i]?.lat && p?.lng === stops[i]?.lng,
    );
  const ready = stops.every((p) => !!p);

  useEffect(() => {
    list([]);
    fail("");
    wait(false);
    if (demo || term.length < 3) return;
    let current = true;
    wait(true);
    const timer = setTimeout(async () => {
      try {
        const response = await ask({
          op: "places",
          query: term,
          near: near && { lat: near.lat, lng: near.lng },
        });
        if (current) list(response.places);
      } catch (e) {
        if (current)
          fail(e instanceof Error ? e.message : "Search unavailable");
      } finally {
        if (current) wait(false);
      }
    }, 350);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ask, demo, term, attempt, near]);

  useEffect(() => {
    if (pinning || !requestFocus.current) return;
    const timer = setTimeout(() => {
      // A place may have been picked meanwhile
      if (requestFocus.current) input.current?.focus();
      requestFocus.current = false;
    }, 120);
    return () => clearTimeout(timer);
  }, [active, stops.length, pinning]);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboard(true),
    );
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      input.current?.blur();
      setKeyboard(false);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  useEffect(() => {
    resultsView.current?.scrollTo({ y: 0, animated: false });
  }, [active, term]);
  function change(i: number, enter = false, list = stops) {
    if (enter && i === active && input.current) input.current.focus();
    requestFocus.current = enter || !list[i];
    if (active !== i) setEditing(false);
    search("");
    edit(i);
  }
  const picked = useRef(0);
  function select(point: Point) {
    // The second half of a double tap would fill the next box too
    if (Date.now() - picked.current < 400) return;
    picked.current = Date.now();
    const next = stops.map((p, i) => (i === active ? point : p));
    setStops(next);
    search("");
    pin(false);
    const empty = next.findIndex((p) => !p);
    if (empty >= 0) {
      requestFocus.current = true;
      edit(empty);
    } else {
      requestFocus.current = false;
      setEditing(false);
      input.current?.blur();
      edit(active || last);
      Keyboard.dismiss();
    }
  }
  function remove(i: number) {
    const next = stops.filter((_, n) => n !== i);
    setEditing(false);
    setStops(next);
    change(
      active === i ? last - 1 : active > i ? active - 1 : active,
      false,
      next,
    );
  }

  if (pinning)
    return (
      <View key="map" style={s.fill}>
        {head(null, () => pin(false))}
        <PinMap
          client={client}
          title={title(active)}
          start={
            stops[active] ||
            stops[active - 1] ||
            stops.find((p) => p) ||
            places[0]
          }
          done={select}
          back={() => pin(false)}
        />
      </View>
    );
  const canSubmit = ready && !same && !term && !keyboard;
  const onMap = (i: number) => {
    if (i !== active) search("");
    edit(i);
    setKeyboard(false);
    setEditing(false);
    Keyboard.dismiss();
    pin(true);
  };
  const height = (i: number) => (short && active !== i ? LOW : TALL);
  /** Trades the places of two boxes that stand next to each other */
  function swap(i: number) {
    const next = [...stops];
    next.splice(i - 1, 2, stops[i], stops[i - 1]);
    setStops(next);
    change(active === i ? i - 1 : active === i - 1 ? i : active, false, next);
  }
  function addStop() {
    setStops([...stops.slice(0, last), undefined, stops[last]]);
    change(last, true);
  }
  return (
    <View
      style={s.fill}
      onLayout={(e) => setShort(e.nativeEvent.layout.height < 500)}
    >
      {head(
        stops.length < most && (
          <Pressable
            accessibilityRole="button"
            onPress={addStop}
            style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}
          >
            <Plus size={16} color={ink} />
            <T b={800} n={14}>
              Add stop
            </T>
          </Pressable>
        ),
      )}
      <View testID="plan-fields" style={styles.route}>
        {stops.map((point, i) => {
          const focused = active === i;
          const between = i > 0 && i < last;
          const label = title(i);
          const compact = short && !focused;
          // Three or four boxes and the keyboard would leave no room for the results
          if (compact && editing && last > 1) return null;
          return (
            <React.Fragment key={i}>
              {i > 0 && !(short && editing && last > 1) && (
                <View style={styles.between}>
                  <View
                    style={[
                      styles.line,
                      {
                        top: 13 - height(i - 1) / 2,
                        bottom: 13 - height(i) / 2,
                      },
                    ]}
                  />
                  {/* While typing the boxes are low, and the button would cover their text */}
                  {!short && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Swap ${title(i - 1).toLowerCase()} and ${title(i).toLowerCase()}`}
                      hitSlop={4}
                      onPress={() => swap(i)}
                      style={({ pressed }) => [
                        styles.swap,
                        pressed && { transform: [{ scale: 0.9 }] },
                      ]}
                    >
                      <ArrowUpDown size={20} color="white" />
                    </Pressable>
                  )}
                </View>
              )}
              <View
                style={[
                  styles.stop,
                  { minHeight: height(i) },
                  focused && styles.active,
                  same && point && twin(i) && { borderColor: red },
                ]}
              >
                <View style={styles.rail}>
                  {between ? (
                    <View style={styles.number}>
                      <T n={11} b={800} c="white">
                        {i}
                      </T>
                    </View>
                  ) : (
                    <StopDot pickup={!i} />
                  )}
                </View>
                <View
                  style={[styles.field, compact && { paddingVertical: 2 }]}
                  accessibilityLabel={"Edit " + label.toLowerCase()}
                >
                  {!compact && (
                    <Pressable
                      onPress={() => change(i, true)}
                      accessibilityRole="button"
                      accessibilityLabel={"Change " + label.toLowerCase()}
                      style={styles.caption}
                    >
                      <T n={12} b={700} c={muted}>
                        {label}
                      </T>
                    </Pressable>
                  )}
                  {focused ? (
                    <View style={styles.editor}>
                      {!query && !editing && !!point && (
                        <View pointerEvents="none" style={styles.current}>
                          <T n={16} b={700} c={ink} lines={1}>
                            {point.label}
                          </T>
                        </View>
                      )}
                      <TextInput
                        key={i + "-" + stops.length}
                        ref={input}
                        onFocus={() => setEditing(true)}
                        onBlur={() => setEditing(false)}
                        cursorColor={primary}
                        autoCorrect={false}
                        autoComplete="off"
                        returnKeyType="search"
                        maxLength={120}
                        accessibilityLabel={"Search " + label.toLowerCase()}
                        placeholder={
                          point && !editing
                            ? ""
                            : !i
                              ? "Search pickup"
                              : between
                                ? "Search stop"
                                : "Where to?"
                        }
                        placeholderTextColor={muted}
                        selectionColor="#B96020"
                        value={query}
                        onChangeText={search}
                        style={styles.search}
                      />
                    </View>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={"Select " + label.toLowerCase()}
                      accessibilityValue={{ text: point?.label }}
                      hitSlop={{ left: 46, top: 8, bottom: 8 }}
                      onPress={() => change(i, true)}
                      style={styles.editor}
                    >
                      <T b={700} n={16} c={point ? ink : muted} lines={1}>
                        {point?.label ||
                          (!i
                            ? "Search pickup"
                            : between
                              ? "Search stop"
                              : "Where to?")}
                      </T>
                    </Pressable>
                  )}
                </View>
                {between && !(focused && !!query) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={"Remove " + label.toLowerCase()}
                    onPress={() => remove(i)}
                    style={styles.action}
                  >
                    <X size={17} color={muted} />
                  </Pressable>
                )}
                {focused && !!query ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear search"
                    onPress={() => {
                      search("");
                      input.current?.focus();
                    }}
                    style={styles.action}
                  >
                    <X size={18} color={ink} />
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Choose ${label.toLowerCase()} on the map`}
                    onPress={() => onMap(i)}
                    style={styles.action}
                  >
                    <View style={[styles.map, compact && { height: 34 }]}>
                      <MapPinned size={19} color={ink} />
                    </View>
                  </Pressable>
                )}
              </View>
            </React.Fragment>
          );
        })}
      </View>
      <ScrollView
        ref={resultsView}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.content}
      >
        {same && !term && (
          <T c={accent}>
            {stops.length > 2
              ? "Two stops in a row are the same place."
              : "Choose a different destination."}
          </T>
        )}
        {!term && active === 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => locate(select)}
            style={styles.locate}
          >
            <View style={styles.badge}>
              <LocateFixed size={19} color={green} />
            </View>
            <T b={800} c={green} n={15}>
              Use current location
            </T>
          </Pressable>
        )}
        {loading ? (
          <LoadingRows />
        ) : error ? (
          <View style={{ gap: 10 }}>
            <T>{error}</T>
            <Btn title="Retry search" soft on={() => retry((v) => v + 1)} />
          </View>
        ) : !demo && term && term.length < 3 ? (
          <T c={muted}>Type at least 3 characters.</T>
        ) : suggestions.length ? (
          <View>
            {!term && (
              <T n={13} b={700} c={muted} style={{ marginBottom: 4 }}>
                {demo ? "Suggested places" : "Recent places"}
              </T>
            )}
            <View>
              {suggestions.map((p, i) => {
                const Icon = term || demo ? MapPin : History;
                return (
                  <Pressable
                    key={p.lat + "-" + p.lng + "-" + i}
                    accessibilityRole="button"
                    onPress={() => select(p)}
                    style={({ pressed }) => [
                      styles.result,
                      pressed && { opacity: 0.55 },
                    ]}
                  >
                    <View style={styles.badge}>
                      <Icon size={18} color={ink} />
                    </View>
                    <View
                      style={[
                        styles.details,
                        i < suggestions.length - 1 && styles.divider,
                      ]}
                    >
                      <T n={15} b={700} lines={2}>
                        {p.label}
                      </T>
                      {!!p.address && p.address !== p.label && (
                        <T n={13} c={muted} lines={1}>
                          {p.address}
                        </T>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {!demo && !!term && (
              <T n={12} c={muted} style={{ marginTop: 8 }}>
                Google Maps
              </T>
            )}
          </View>
        ) : term ? (
          <View style={{ gap: 8 }}>
            <T n={16} b={800}>
              No places found
            </T>
            <T c={muted}>Try another name or move the map pin.</T>
            <Btn title="Choose on the map" on={() => onMap(active)} />
          </View>
        ) : null}
      </ScrollView>
      {canSubmit && (
        <Rise style={s.footer}>
          <Btn
            title={prices}
            arrow
            on={() => {
              Keyboard.dismiss();
              submit(stops as Point[]);
            }}
          />
        </Rise>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: edge,
    backgroundColor: surface,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 22,
    gap: 14,
  },
  route: { marginHorizontal: 20, marginTop: 4 },
  stop: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 2,
    borderColor: edge,
    backgroundColor: surface,
    paddingRight: 7,
  },
  active: { borderColor: primary, backgroundColor: "white" },
  // Over the boxes above and below it
  between: {
    height: GAP,
    zIndex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  line: {
    position: "absolute",
    left: 23.5,
    width: 2,
    borderRadius: 1,
    backgroundColor: "#A9B4C0",
  },
  swap: {
    width: 40,
    height: 40,
    marginVertical: (GAP - 40) / 2,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: "white",
    backgroundColor: primary,
    alignItems: "center",
    justifyContent: "center",
  },
  rail: {
    alignItems: "center",
    justifyContent: "center",
    width: 46,
    alignSelf: "stretch",
  },
  number: {
    backgroundColor: ink,
    borderRadius: 10,
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  field: { flex: 1, paddingRight: 4, paddingVertical: 3 },
  caption: { justifyContent: "flex-end", minHeight: 21 },
  editor: { justifyContent: "center", minHeight: 31 },
  current: { ...StyleSheet.absoluteFill, justifyContent: "center" },
  search: {
    padding: 0,
    fontFamily: "Bold",
    fontSize: 16,
    minHeight: 31,
    letterSpacing: -0.36,
    color: ink,
  },
  action: {
    alignItems: "center",
    justifyContent: "center",
    width: 44,
    height: 44,
  },
  map: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "white",
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: surface,
  },
  locate: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 14,
  },
  result: { flexDirection: "row", gap: 14, alignItems: "center" },
  divider: {
    borderBottomColor: border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  details: {
    flex: 1,
    gap: 3,
    minHeight: 64,
    justifyContent: "center",
    paddingVertical: 10,
  },
});
