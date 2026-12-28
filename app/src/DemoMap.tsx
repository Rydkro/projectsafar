import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  PanResponder,
  Platform,
  Pressable,
  View,
  StyleSheet,
  Text,
} from "react-native";
import Svg, { G, Path, Rect, Text as Label } from "react-native-svg";
import { MapProps, PinProps, Point } from "./data";
import { ink, mapColors, VehicleMarker } from "./Art";
import { focusPoints, offsetKm, visibleRiders } from "./camera";
import { useReducedMotion } from "./Motion";
const avenues = [
  "M-20 340 L75 294 148 248 188 226 228 169 316 118 426 76",
  "M55 -10L87 71 139 124 170 162 188 226 215 313 246 430",
  "M-20 143L59 145 139 124 251 92 331 73 411 71",
  "M-10 232L66 215 127 215 188 226 269 265 424 340",
  "M315 -30L295 75 316 118 327 190 315 262 287 442",
  "M89 422L117 356 170 328 215 313 378 213 420 200",
];
const streets = Array.from(
  { length: 23 },
  (_, i) => `M-90 ${i * 24 - 76}h630M${i * 25 - 70} -100v650`,
).join(" ");
const Blocks = React.memo(function Blocks() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 400 400"
      preserveAspectRatio="none"
    >
      <Rect width="400" height="400" fill={mapColors.land} />
      <G rotation={-15} origin="200,180">
        <Path d={streets} stroke="#FAFBFC" strokeWidth="3" fill="none" />
        <Path
          d={
            "M-20 66H420M-20 238H420M80 -50V450M229 -60V470M355 -30V420M-50 374H460"
          }
          stroke={mapColors.road}
          strokeWidth="7"
          fill="none"
        />
        <Path
          d="M55 115H129V160H55Z M234 262H278V321H234Z M330 90H401V137H330Z M7 288H77V342H7Z M259 17H327V63H259Z"
          fill={mapColors.park}
        />
        <Path
          d="M63 120L119 152M67 147L122 120M241 271L261 291L259 315M18 289L55 333"
          stroke="#E4F3E8"
          strokeWidth="3"
          fill="none"
        />
      </G>
      <Path
        d="M-20 80L75 169L53 190L12 165L-30 153Z M291 345L363 305L400 326L423 384L300 396Z M177 -10L189 57L230 60L275 -5Z"
        fill={mapColors.park}
      />
      <Path
        d="M-10 348 Q72 394 133 413M396 -10Q366 93 412 155"
        stroke={mapColors.water}
        strokeWidth="26"
        fill="none"
      />
      {avenues.map((d, i) => (
        <G key={i}>
          <Path
            d={d}
            stroke={mapColors.edge}
            strokeWidth={i < 2 ? 14 : 10}
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d={d}
            stroke={mapColors.road}
            strokeWidth={i < 2 ? 11 : 8}
            strokeLinejoin="round"
            fill="none"
          />
        </G>
      ))}
      <Path
        d="M-10 65L98 91L188 76L260 35L320 -10"
        stroke={mapColors.road}
        strokeWidth="5"
        fill="none"
      />
      <Path
        d="M-10 65L98 91L188 76L260 35L320 -10"
        stroke="#BCC5CD"
        strokeDasharray="8 4"
        strokeWidth="2"
        fill="none"
      />
      {[
        ["CIVIL LINES", 74, 119],
        ["SECTOR 14", 292, 360],
        ["MODEL TOWN", 250, 207],
        ["Town Park", 58, 256],
        ["PLA", 96, 328],
        ["Delhi Road", 233, 156],
      ].map(([s, x, y], i) => (
        <Label
          x={x}
          y={y}
          key={s}
          fill={mapColors.label}
          fontSize={9}
          fontWeight="600"
          rotation={i === 5 ? -29 : 0}
          origin={x + "," + y}
        >
          {s}
        </Label>
      ))}
    </Svg>
  );
});
const native = Platform.OS !== "web";
function Pulse({ size, still }: { size: number; still: boolean }) {
  const wave = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.timing(wave, {
        toValue: 1,
        duration: 2250,
        easing: Easing.out(Easing.quad),
        useNativeDriver: native,
        isInteraction: false,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [still, wave]);
  return (
    <View
      style={{
        position: "absolute",
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.5,
        borderColor: mapColors.radius,
        backgroundColor: mapColors.wash,
      }}
    >
      {!still && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: size / 2,
              borderWidth: 2,
              borderColor: mapColors.radius,
              backgroundColor: "#FF852238",
              opacity: Animated.subtract(1, wave),
              transform: [{ scale: wave }],
            },
          ]}
        />
      )}
    </View>
  );
}
function Pin({
  x,
  y,
  children,
  still,
}: {
  x: number;
  y: number;
  children: React.ReactNode;
  still: boolean;
}) {
  const pos = useRef(new Animated.ValueXY({ x, y })).current;
  useEffect(() => {
    if (still) {
      pos.setValue({ x, y });
      return;
    }
    const a = Animated.timing(pos, {
      toValue: { x, y },
      duration: 490,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: native,
    });
    a.start();
    return () => a.stop();
  }, [x, y, still, pos]);
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        alignItems: "center",
        justifyContent: "center",
        transform: pos.getTranslateTransform(),
      }}
    >
      {children}
    </Animated.View>
  );
}
export default function DemoMap(props: MapProps) {
  const {
    from,
    via = [],
    to,
    driver,
    rider,
    radius,
    stage,
    overview,
    top,
    vehicle,
    reset,
  } = props;
  const [size, resize] = useState({ width: 0, height: 0 });
  const [zoom, zoomTo] = useState(false);
  const still = useReducedMotion();
  const { width: w, height: h } = size;
  const points = focusPoints(props);
  const origin = points[0] || from || driver || to;
  const positions = points.map((point) => offsetKm(point, origin));
  const xs = positions.map((p) => p.x),
    ys = positions.map((p) => p.y);
  const xMin = Math.min(0, ...xs),
    xMax = Math.max(0, ...xs),
    yMin = Math.min(0, ...ys),
    yMax = Math.max(0, ...ys);
  const minSpan = stage === "location" ? 2.6 : stage === "pickup" ? 0.53 : 0.25;
  const upper = Math.min(top + 92, h * 0.48),
    lower = Math.min(111, h * 0.32);
  const usable = Math.max(42, h - upper - lower);
  const scale = Math.min(
    Math.max(100, w - 108) / Math.max(minSpan, xMax - xMin, (radius || 0) * 2),
    usable / Math.max(minSpan, yMax - yMin, (radius || 0) * 2),
  );
  const position = (point: Point) => {
    const p = offsetKm(point, origin);
    return {
      x: w / 2 + (p.x - (xMax + xMin) / 2) * scale,
      y: upper + usable / 2 + (p.y - (yMax + yMin) / 2) * scale,
    };
  };
  const route = stage === "route" || stage === "trip" || overview;
  // Close stops would cover each other's names: try each side, else leave the name out
  const taken: { x: number; y: number }[] = [];
  function placeLabel(point: Point) {
    const { x, y } = position(point);
    const sides = x < w / 2 ? [15, -139] : [-139, 15];
    const tops = y > h / 2 ? [0, -26, 26, -52] : [-26, 0, -52, 26];
    for (const top of tops)
      for (const side of sides) {
        const left = Math.min(w - x - 128, Math.max(4 - x, side));
        const at = { x: x + left, y: y + top };
        if (
          taken.every(
            (p) => Math.abs(p.x - at.x) > 126 || Math.abs(p.y - at.y) > 27,
          )
        ) {
          taken.push(at);
          return { left, top };
        }
      }
    return { display: "none" as const };
  }
  const riders = visibleRiders(props).filter((p) => {
    const { x, y } = position(p);
    return x > 22 && x < w - 22 && y > top + 66 && y < h - 80;
  });
  const start = stage === "trip" && !overview && driver ? driver : from;
  const showRoute = route && start && to;
  const a = start && position(start),
    b = to && position(to);
  const legs = [a, ...via.map(position), b].filter((p) => !!p);
  const line = legs.slice(1).reduce(
    (d, z, i) => {
      const [x, y] = [z.x - legs[i].x, z.y - legs[i].y];
      return `${d} l${x * 0.52} ${y * 0.19} l${x * -0.08} ${y * 0.51} L${z.x} ${z.y}`;
    },
    legs.length ? `M${legs[0].x} ${legs[0].y}` : "",
  );
  const camera = useRef(new Animated.Value(1)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const magnify = useRef(new Animated.Value(1)).current;
  const level = overview
    ? 1.02
    : radius
      ? 1.6 - Math.log2(1 + radius) * 0.22
      : stage === "pickup"
        ? 1.65
        : stage === "location"
          ? 1.3
          : 1.04;
  const shift =
    stage === "pickup" && !overview ? -24 : stage === "search" ? 15 : 0;
  useEffect(() => zoomTo(false), [stage, radius, reset, overview]);
  useEffect(() => {
    const values = [
      [camera, level],
      [slide, shift],
      [magnify, zoom ? 1.28 : 1],
      [fade, 1],
    ] as const;
    if (still) {
      values.forEach(([v, target]) => v.setValue(target));
      return;
    }
    fade.setValue(0.35);
    const animation = Animated.parallel(
      values.map(([v, target]) =>
        Animated.timing(v, {
          toValue: target,
          duration: 540,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: native,
          isInteraction: false,
        }),
      ),
    );
    animation.start();
    return () => animation.stop();
  }, [level, shift, zoom, still, camera, slide, fade, magnify]);
  return (
    <Pressable
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: mapColors.land, overflow: "hidden" },
      ]}
      accessibilityRole="button"
      accessibilityLabel={zoom ? "Zoom out map" : "Zoom in map"}
      onPress={() => zoomTo(!zoom)}
      onLayout={(e) => resize(e.nativeEvent.layout)}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { transform: [{ scale: magnify }] }]}
        pointerEvents="none"
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { transform: [{ translateX: slide }, { scale: camera }] },
          ]}
        >
          <Blocks />
        </Animated.View>
        {!!w && !!h && !!origin && (
          <>
            {showRoute && a && b && (
              <Animated.View
                style={[StyleSheet.absoluteFill, { opacity: fade }]}
              >
                <Svg width="100%" height="100%">
                  {[mapColors.road, mapColors.route].map((color, i) => (
                    <Path
                      key={color}
                      d={line}
                      stroke={color}
                      fill="none"
                      strokeWidth={i ? 4 : 8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </Svg>
              </Animated.View>
            )}
            {stage === "location" && from && (
              <Pin {...position(from)} still={still}>
                <View style={s.halo} />
              </Pin>
            )}
            {riders.map((p, i) => (
              <Pin key={p.vehicle + "-" + i} {...position(p)} still={still}>
                <View style={s.car}>
                  <VehicleMarker kind={p.vehicle} />
                </View>
              </Pin>
            ))}
            {from && (stage !== "trip" || overview || !driver) && (
              <Pin {...position(from)} still={still}>
                {!!radius && <Pulse size={radius * scale * 2} still={still} />}
                <View style={s.pin}>
                  <View style={s.dot} />
                </View>
                {h > 245 && stage !== "location" && (
                  <View
                    style={[s.place, route ? placeLabel(from) : { top: 15 }]}
                  >
                    <Text style={s.name} numberOfLines={1}>
                      {from.label}
                    </Text>
                  </View>
                )}
              </Pin>
            )}
            {showRoute &&
              via.map((p, i) => (
                <Pin key={"stop" + i} {...position(p)} still={still}>
                  <View style={[s.pin, { backgroundColor: ink }]}>
                    <View style={s.dot} />
                  </View>
                  {h > 245 && (
                    <View style={[s.place, placeLabel(p)]}>
                      <Text style={s.name} numberOfLines={1}>
                        {i + 1}. {p.label}
                      </Text>
                    </View>
                  )}
                </Pin>
              ))}
            {showRoute && b && (
              <Pin {...b} still={still}>
                <View
                  style={[
                    s.pin,
                    { backgroundColor: mapColors.route, borderRadius: 6 },
                  ]}
                >
                  <View style={s.dot} />
                </View>
                {h > 245 && (
                  <View style={[s.place, placeLabel(to)]}>
                    <Text style={s.name} numberOfLines={1}>
                      {to.label}
                    </Text>
                  </View>
                )}
              </Pin>
            )}
            {driver && (
              <Pin {...position(driver)} still={still}>
                <View style={s.car}>
                  <VehicleMarker kind={vehicle || "Bike"} assigned />
                </View>
                {stage === "pickup" && !rider && (
                  <View
                    style={[
                      s.place,
                      {
                        bottom: 31,
                        left: Math.max(
                          -position(driver).x + 5,
                          Math.min(-62, w - position(driver).x - 129),
                        ),
                      },
                    ]}
                  >
                    <Text style={s.name}>Your rider</Text>
                  </View>
                )}
              </Pin>
            )}
          </>
        )}
      </Animated.View>
    </Pressable>
  );
}
/** The drawn map under the pin when a place is chosen by hand */
export function DemoPin({ start, move }: PinProps) {
  const [at, drag] = useState({ x: 0, y: 0 });
  const [hand] = useState(() => {
    let from = { x: 0, y: 0 };
    // The drawing shows about 2.6 km across 400 points
    const degrees = 2.6 / 400 / 111.32;
    const spot = (g: { dx: number; dy: number }) => ({
      x: Math.max(-150, Math.min(150, from.x + g.dx)),
      y: Math.max(-150, Math.min(150, from.y + g.dy)),
    });
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => drag(spot(g)),
      onPanResponderRelease: (_, g) => {
        from = spot(g);
        move(start.lat + from.y * degrees, start.lng - from.x * degrees);
      },
    });
  });
  return (
    <View
      testID="pin-area"
      style={[StyleSheet.absoluteFill, { backgroundColor: mapColors.land }]}
      {...hand.panHandlers}
    >
      <View
        style={{
          position: "absolute",
          top: -150,
          left: -150,
          right: -150,
          bottom: -150,
          transform: [{ translateX: at.x }, { translateY: at.y }],
        }}
      >
        <Blocks />
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  car: { position: "absolute" },
  place: {
    position: "absolute",
    borderRadius: 14,
    backgroundColor: "white",
    boxShadow: "0 2px 7px #17213130",
    paddingHorizontal: 10,
    paddingVertical: 5,
    width: 124,
  },
  name: {
    textAlign: "center",
    color: ink,
    fontSize: 12,
    fontFamily: "Bold",
  },
  pin: {
    position: "absolute",
    width: 21,
    height: 21,
    borderRadius: 12,
    borderColor: "white",
    borderWidth: 3,
    backgroundColor: mapColors.pickup,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { backgroundColor: "white", width: 5, height: 5, borderRadius: 3 },
  halo: {
    position: "absolute",
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#12BA8740",
    borderColor: "#39E3AA82",
    borderWidth: 1.5,
  },
});
