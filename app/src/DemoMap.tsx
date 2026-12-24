import React from "react";
import { View, StyleSheet, Text } from "react-native";
import Svg, { G, Path, Rect, Circle, Text as Label } from "react-native-svg";
import { Navigation } from "./Icons";
import { MapProps } from "./data";
import { ink, muted, saffron, orange, Vehicle } from "./Art";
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
      <Rect width="400" height="400" fill="#ffffff" />
      <G rotation={-15} origin="200,180">
        <Path d={streets} stroke="#dadada" strokeWidth="4" fill="none" />
        <Path
          d={
            "M-20 66H420M-20 238H420M80 -50V450M229 -60V470M355 -30V420M-50 374H460"
          }
          stroke="#c4c4c4"
          strokeWidth="7"
          fill="none"
        />
        <Path
          d="M55 115H129V160H55Z M234 262H278V321H234Z M330 90H401V137H330Z M7 288H77V342H7Z M259 17H327V63H259Z"
          fill="#d0d0d0"
        />
        <Path
          d="M63 120L119 152M67 147L122 120M241 271L261 291L259 315M18 289L55 333"
          stroke="#ffffff"
          strokeWidth="3"
          fill="none"
        />
      </G>
      <Path
        d="M-20 80L75 169L53 190L12 165L-30 153Z M291 345L363 305L400 326L423 384L300 396Z M177 -10L189 57L230 60L275 -5Z"
        fill="#d0d0d0"
      />
      <Path
        d="M-10 348 Q72 394 133 413M396 -10Q366 93 412 155"
        stroke="#b0b0b0"
        strokeWidth="26"
        fill="none"
      />
      {avenues.map((d, i) => (
        <G key={i}>
          <Path
            d={d}
            stroke="#8f8f8f"
            strokeWidth={i < 2 ? 14 : 10}
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d={d}
            stroke={"white"}
            strokeWidth={i < 2 ? 11 : 8}
            strokeLinejoin="round"
            fill="none"
          />
        </G>
      ))}
      <Path
        d="M-10 65L98 91L188 76L260 35L320 -10"
        stroke="#8f8f8f"
        strokeWidth="5"
        fill="none"
      />
      <Path
        d="M-10 65L98 91L188 76L260 35L320 -10"
        stroke="#fff"
        strokeDasharray="8 4"
        strokeWidth="2"
        fill="none"
      />
      {[
        ["CIVIL LINES", 38, 113],
        ["SECTOR 14", 292, 360],
        ["MODEL TOWN", 250, 207],
        ["Town Park", 58, 256],
        ["PLA", 96, 328],
        ["Delhi Road", 233, 156],
        ["Hisar", 189, 90],
      ].map(([s, x, y], i) => (
        <Label
          x={x}
          y={y}
          key={s}
          fill={muted}
          fontSize={i === 6 ? 15 : 9}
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
export default function DemoMap({ from, to, nearby, driver, rider }: MapProps) {
  const route = Boolean(from && to);
  const d = "M116 284L108 274L148 248L188 226L170 162L222 147L242 131L280 120";
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Blocks />
      {route && (
        <Svg
          style={StyleSheet.absoluteFill}
          width="100%"
          height="100%"
          viewBox="0 0 400 400"
          preserveAspectRatio="none"
        >
          <Path
            d={d}
            fill="none"
            stroke="white"
            strokeLinejoin="round"
            strokeWidth="10"
          />
          <Path
            d={d}
            fill="none"
            stroke={ink}
            strokeWidth="5"
            strokeLinejoin="round"
          />
        </Svg>
      )}
      {!rider &&
        nearby.slice(0, 4).map((u, i) => (
          <View
            key={i}
            style={[
              s.car,
              {
                left: ([14, 79, 46, 9][i] + "%") as any,
                top: ([40, 61, 26, 75][i] + "%") as any,
              },
            ]}
          >
            <Vehicle kind={u.vehicle} w={34} />
          </View>
        ))}
      {route && (
        <>
          <View
            style={[s.pin, { left: "29%", top: "71%", backgroundColor: ink }]}
          >
            <View style={s.dot} />
          </View>
          <View
            style={[
              s.pin,
              {
                left: "70%",
                top: "30%",
                backgroundColor: orange,
                borderRadius: 6,
              },
            ]}
          >
            <View style={[s.dot, { borderRadius: 1 }]} />
          </View>
          <View
            style={[
              s.place,
              { left: "29%", top: "71%", marginTop: 15, marginLeft: -48 },
            ]}
          >
            <Text numberOfLines={1} style={s.name}>
              {from?.label}
            </Text>
          </View>
          <View
            style={[
              s.place,
              { left: "70%", top: "30%", marginTop: 14, marginLeft: -47 },
            ]}
          >
            <Text numberOfLines={1} style={s.name}>
              {to?.label}
            </Text>
          </View>
        </>
      )}
      {(driver || !route) && (
        <View
          style={[
            s.halo,
            route && {
              left: "36%",
              top: "52%",
              width: 48,
              height: 48,
              marginLeft: -24,
              marginTop: -24,
            },
          ]}
        >
          <View style={s.nav}>
            <Navigation
              size={21}
              color={saffron}
              style={{ transform: [{ rotate: "24deg" }] }}
            />
          </View>
        </View>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  car: {
    position: "absolute",
    paddingHorizontal: 4,
    paddingVertical: 7,
    backgroundColor: "#ffffffe0",
    borderRadius: 30,
    boxShadow: "0 3px 8px #00000026",
  },
  place: {
    position: "absolute",
    borderRadius: 16,
    backgroundColor: "#ffffffe6",
    paddingHorizontal: 11,
    paddingVertical: 6,
    maxWidth: 155,
    boxShadow: "0 2px 7px #00000020",
  },
  name: { color: ink, fontSize: 11, fontFamily: "Bold" },
  pin: {
    position: "absolute",
    marginTop: -11,
    marginLeft: -11,
    width: 22,
    height: 22,
    borderRadius: 13,
    borderColor: "white",
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 1px 6px #26291950",
  },
  dot: { backgroundColor: "#fff", width: 6, height: 6, borderRadius: 5 },
  halo: {
    position: "absolute",
    left: "50%",
    top: "54%",
    marginLeft: -54,
    marginTop: -54,
    width: 108,
    height: 108,
    borderRadius: 90,
    backgroundColor: "transparent",
    borderColor: saffron,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  nav: {
    width: 42,
    height: 42,
    borderRadius: 30,
    borderWidth: 3,
    borderColor: "white",
    backgroundColor: ink,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 2px 10px #00000050",
  },
});
