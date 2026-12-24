import React, { useEffect, useRef, useState } from "react";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { StyleSheet, View } from "react-native";
import { MapProps, Point, decode } from "./data";
import { ink, green, saffron, orange, red } from "./Art";
import DemoMap from "./DemoMap";
const coord = (p: Point) => ({ latitude: p.lat, longitude: p.lng });
function LiveMap({
  from,
  to,
  nearby,
  driver,
  rider,
  line,
  reset,
  pick,
}: MapProps) {
  const ref = useRef<MapView>(null),
    [ready, set] = useState(false);
  const start = from || driver || { lat: 29.15, lng: 75.72, label: "Hisar" };
  useEffect(() => {
    if (!ready) return;
    const points = [
      ...(line ? decode(line) : []),
      ...[from, to, driver].filter(Boolean).map((p) => coord(p!)),
    ];
    if (points.length > 1)
      ref.current?.fitToCoordinates(points, {
        edgePadding: { top: 85, bottom: 55, left: 33, right: 33 },
        animated: false,
      });
    else if (points.length)
      ref.current?.animateToRegion(
        { ...points[0], latitudeDelta: 0.024, longitudeDelta: 0.024 },
        150,
      );
  }, [
    ready,
    from?.lat,
    from?.lng,
    to?.lat,
    to?.lng,
    reset,
    line,
    driver?.lat,
    driver?.lng,
  ]);
  return (
    <>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        initialRegion={{
          ...coord(start),
          latitudeDelta: 0.04,
          longitudeDelta: 0.04,
        }}
        style={StyleSheet.absoluteFill}
        // Otherwise it turns black on phones in dark mode
        userInterfaceStyle="light"
        customMapStyle={[{ stylers: [{ saturation: -100 }] }]}
        onMapReady={() => set(true)}
        onLongPress={(e) =>
          pick?.({
            lat: e.nativeEvent.coordinate.latitude,
            lng: e.nativeEvent.coordinate.longitude,
            label: "Pinned location",
          })
        }
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
      >
        {from && (
          <Marker
            coordinate={coord(from)}
            title={from.label}
            pinColor={green}
          />
        )}
        {to && (
          <Marker coordinate={coord(to)} title={to.label} pinColor={red} />
        )}
        {line && (
          <Polyline
            coordinates={decode(line)}
            strokeColor={ink}
            strokeWidth={5}
          />
        )}
        {driver && (
          <Marker coordinate={coord(driver)} title="Rider" pinColor={orange} />
        )}
        {!rider &&
          nearby.map((p, i) => (
            <Marker
              key={i}
              coordinate={coord(p)}
              title={p.vehicle}
              pinColor={saffron}
            />
          ))}
      </MapView>
      {/* Once the map closes, Android keeps cropping the app to what was drawn over it.
          Without this line at the very top, the clock sits on a black band on every other page. */}
      <View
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
  return p.demo ? <DemoMap {...p} /> : <LiveMap {...p} />;
}
