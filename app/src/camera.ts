import { MapProps, Point } from "./data";
export function offsetKm(point: Point, origin: Point) {
  return {
    x:
      (point.lng - origin.lng) *
      111.32 *
      Math.cos((origin.lat * Math.PI) / 180),
    y: (origin.lat - point.lat) * 111.32,
  };
}
export function visibleRiders({
  stage,
  nearby,
  from,
  rider,
  radius,
  vehicle,
}: MapProps) {
  if (rider || !from || (stage !== "location" && stage !== "search")) return [];
  if (stage === "location") return nearby;
  return nearby.filter((point) => {
    const { x, y } = offsetKm(point, from);
    return point.vehicle === vehicle && Math.hypot(x, y) <= (radius || 0);
  });
}
export function focusPoints({
  from,
  via = [],
  to,
  driver,
  stage,
  overview,
}: MapProps) {
  const points =
    stage === "location"
      ? [from || driver]
      : stage === "search"
        ? [from]
        : !overview && stage === "pickup"
          ? [from, driver]
          : !overview && stage === "trip"
            ? [driver || from, ...via, to]
            : [from, ...via, to, driver];
  return points.filter((p): p is Point => !!p);
}
export function searchBounds(point: Point, radius: number) {
  const lat = radius / 111.32;
  const lng = lat / Math.cos((point.lat * Math.PI) / 180);
  return [
    { latitude: point.lat - lat, longitude: point.lng - lng },
    { latitude: point.lat + lat, longitude: point.lng + lng },
  ];
}
