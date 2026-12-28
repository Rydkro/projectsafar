import React, { useEffect, useMemo, useRef, useState } from "react";
import MapView, {
  Circle,
  Marker,
  Polyline,
  PROVIDER_GOOGLE,
} from "react-native-maps";
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { MapProps, PinProps, Point, decode } from "./data";
import { focusPoints, searchBounds, visibleRiders } from "./camera";
import { ink, mapColors, VehicleMarker } from "./Art";
import { useReducedMotion } from "./Motion";
import DemoMap, { DemoPin } from "./DemoMap";

const mapStyle = [
  { elementType: "geometry", stylers: [{ color: mapColors.land }] },
  { elementType: "labels.text.fill", stylers: [{ color: mapColors.label }] },
  { elementType: "labels.text.stroke", stylers: [{ color: mapColors.road }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  {
    featureType: "poi.park",
    elementType: "geometry",
    stylers: [{ color: mapColors.park }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: mapColors.water }],
  },
  {
    featureType: "road",
    elementType: "geometry.fill",
    stylers: [{ color: mapColors.road }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: mapColors.edge }],
  },
  {
    featureType: "road.arterial",
    elementType: "geometry.fill",
    stylers: [{ color: mapColors.road }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.fill",
    stylers: [{ color: "#FFEDC3" }],
  },
];
const keyed = !!Constants.expoConfig?.extra?.maps?.[Platform.OS];
const coord = (p: Point) => ({ latitude: p.lat, longitude: p.lng });
const MarkerAnimated = Animated.createAnimatedComponent(Marker);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
function SearchArea({
  point,
  km,
  still,
}: {
  point: Point;
  km: number;
  still: boolean;
}) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    progress.setValue(0);
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 2300,
        easing: Easing.out(Easing.quad),
        useNativeDriver: false,
        isInteraction: false,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [km, progress, still]);
  const center = coord(point);
  return (
    <>
      <Circle
        center={center}
        radius={km * 1000}
        strokeWidth={2}
        strokeColor={mapColors.radius}
        fillColor={mapColors.wash}
      />
      {!still && (
        <AnimatedCircle
          center={center}
          radius={Animated.multiply(progress, km * 1000)}
          strokeColor="#D4510CA0"
          fillColor="#FF8F2114"
          strokeWidth={1}
        />
      )}
    </>
  );
}
/** Android copies a marker's picture once tracking stops, so it must have been drawn by then */
function useTracking(on: unknown) {
  const [track, set] = useState(true);
  useEffect(() => {
    set(true);
    const timer = setTimeout(() => set(false), 900);
    return () => clearTimeout(timer);
  }, [on]);
  return track;
}
function Nearby({ point }: { point: MapProps["nearby"][number] }) {
  return (
    <Marker
      coordinate={coord(point)}
      title={point.vehicle + " nearby"}
      tracksViewChanges={useTracking(point.vehicle)}
      anchor={{ x: 0.5, y: 0.5 }}
    >
      <VehicleMarker kind={point.vehicle} />
    </Marker>
  );
}
/** A stop on the route with its name on the map */
function Place({
  point,
  color,
  n,
}: {
  point: Point;
  color: string;
  n?: number;
}) {
  return (
    <Marker
      coordinate={coord(point)}
      title={point.label}
      tracksViewChanges={useTracking(point.label)}
      anchor={{ x: 0.5, y: 0.83 }}
      zIndex={3}
    >
      <View collapsable={false} style={{ alignItems: "center", gap: 3 }}>
        <View
          style={{
            backgroundColor: "white",
            boxShadow: "0 2px 7px #17213130",
            borderRadius: 13,
            paddingHorizontal: 10,
            paddingVertical: 5,
            maxWidth: 170,
          }}
        >
          <Text
            numberOfLines={1}
            style={{ color: ink, fontSize: 12, fontFamily: "Bold" }}
          >
            {n ? n + ". " : ""}
            {point.label.split(",")[0]}
          </Text>
        </View>
        <View
          style={{
            width: 20,
            height: 20,
            borderRadius: 10,
            borderWidth: 5,
            borderColor: color,
            backgroundColor: "white",
          }}
        />
      </View>
    </Marker>
  );
}
function Driver({
  point,
  kind,
  still,
}: {
  point: Point;
  kind: MapProps["vehicle"];
  still: boolean;
}) {
  const coordinate = useRef({
    latitude: new Animated.Value(point.lat),
    longitude: new Animated.Value(point.lng),
  }).current;
  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(coordinate.latitude, {
        toValue: point.lat,
        duration: still ? 0 : 680,
        useNativeDriver: false,
        isInteraction: false,
      }),
      Animated.timing(coordinate.longitude, {
        toValue: point.lng,
        duration: still ? 0 : 680,
        useNativeDriver: false,
        isInteraction: false,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [point.lat, point.lng, coordinate, still]);
  return (
    <MarkerAnimated
      coordinate={coordinate}
      title="Rider"
      zIndex={4}
      anchor={{ x: 0.5, y: 0.5 }}
    >
      <VehicleMarker kind={kind || "Bike"} assigned />
    </MarkerAnimated>
  );
}
function LiveMap(props: MapProps) {
  const {
    from,
    via = [],
    to,
    driver,
    stage,
    radius,
    overview,
    reset,
    line,
    pick,
    vehicle,
    top,
  } = props;
  const ref = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const [height, resize] = useState(0);
  const manual = useRef(false);
  const reduce = useReducedMotion();
  const path = useMemo(() => (line ? decode(line) : []), [line]);
  const points = focusPoints(props);
  const start = points[0] || { lat: 29.15, lng: 75.72, label: "Hisar" };
  const full = overview || stage === "route";
  const route = full || stage === "trip";
  useEffect(() => {
    manual.current = false;
  }, [stage, radius, reset, overview, from?.lat, from?.lng, to?.lat, to?.lng]);
  useEffect(() => {
    if (!ready || !height || manual.current || !points.length) return;
    const frame = points.map(coord);
    if (full) frame.push(...path);
    if (from && radius) frame.push(...searchBounds(from, radius));
    const first = frame[0];
    const timer = setTimeout(() => {
      if (manual.current) return;
      if (
        frame.every(
          (p) =>
            Math.abs(p.latitude - first.latitude) +
              Math.abs(p.longitude - first.longitude) <
            0.0015,
        )
      ) {
        const delta = stage === "pickup" ? 0.003 : 0.022;
        ref.current?.animateToRegion(
          { ...first, latitudeDelta: delta, longitudeDelta: delta },
          reduce ? 0 : 560,
        );
      } else {
        ref.current?.fitToCoordinates(frame, {
          edgePadding: {
            top: Math.min(top + 84, Math.round(height * 0.32)),
            bottom: Math.min(114, Math.round(height * 0.34)),
            left: 50,
            right: 50,
          },
          animated: !reduce,
        });
      }
    }, 70);
    return () => clearTimeout(timer);
  }, [
    ready,
    height,
    stage,
    radius,
    overview,
    reset,
    from?.lat,
    from?.lng,
    to?.lat,
    to?.lng,
    driver?.lat,
    driver?.lng,
    path,
    reduce,
    top,
    via.map((p) => p.lat + "," + p.lng).join(),
  ]);
  return (
    <>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        initialRegion={{
          ...coord(start),
          latitudeDelta: 0.03,
          longitudeDelta: 0.03,
        }}
        style={StyleSheet.absoluteFill}
        customMapStyle={mapStyle}
        userInterfaceStyle="light"
        onLayout={(e) => resize(e.nativeEvent.layout.height)}
        onMapReady={() => setReady(true)}
        onPanDrag={() => {
          manual.current = true;
        }}
        onRegionChangeComplete={(_, event) => {
          if (event?.isGesture) manual.current = true;
        }}
        onLongPress={(e) =>
          pick?.({
            lat: e.nativeEvent.coordinate.latitude,
            lng: e.nativeEvent.coordinate.longitude,
            label: "Pinned location",
          })
        }
        showsUserLocation={stage === "location"}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        zoomEnabled
        scrollEnabled
      >
        {from && !!radius && (
          <SearchArea point={from} km={radius} still={reduce} />
        )}
        {route && path.length > 1 && (
          <Polyline
            coordinates={path}
            strokeColor={mapColors.route}
            strokeWidth={5}
          />
        )}
        {from && (stage !== "trip" || full) && (
          <Place point={from} color={mapColors.pickup} />
        )}
        {route &&
          via.map((p, i) => <Place key={i} point={p} color={ink} n={i + 1} />)}
        {to && route && <Place point={to} color={mapColors.route} />}
        {visibleRiders(props).map((p, i) => (
          <Nearby
            key={p.vehicle + "-" + p.lat + "-" + p.lng + "-" + i}
            point={p}
          />
        ))}
        {driver && <Driver point={driver} kind={vehicle} still={reduce} />}
      </MapView>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 1,
          backgroundColor: "rgba(255,255,255,0.01)",
        }}
      />
    </>
  );
}
export default function Map(p: MapProps) {
  return p.demo || !keyed ? <DemoMap {...p} /> : <LiveMap {...p} />;
}
export function PinArea({ demo, start, move }: PinProps) {
  if (demo || !keyed) return <DemoPin demo start={start} move={move} />;
  return (
    <MapView
      provider={PROVIDER_GOOGLE}
      style={StyleSheet.absoluteFill}
      customMapStyle={mapStyle}
      userInterfaceStyle="light"
      initialRegion={{
        ...coord(start),
        latitudeDelta: 0.006,
        longitudeDelta: 0.006,
      }}
      showsUserLocation
      showsMyLocationButton={false}
      toolbarEnabled={false}
      onRegionChangeComplete={(r, event) => {
        // The first report is only the map settling on the start
        if (event?.isGesture) move(r.latitude, r.longitude);
      }}
    />
  );
}
