export type Point = {
  lat: number;
  lng: number;
  label: string;
  address?: string;
  /** The phone shares only the area, not the exact place */
  rough?: boolean;
};
export type Kind = "Bike" | "Auto" | "Cab";
export type User = {
  alerts: boolean;
  inbox: {
    title: string;
    body: string;
    at: number;
    ride: string;
    read: boolean;
  }[];
  id: string;
  name: string;
  phone: string;
  approved: boolean;
  vehicle: Kind;
  plate: string;
  trial_end: number;
  upi: string;
  autopay: string;
  until: number;
  online: boolean;
  pos: Point;
  seen: number;
  applied: number;
  licence: string;
  rating: Rating;
  /** From riders, for this person as a customer */
  guestRating: Rating;
};
export type Rating = { stars: number; count: number };
export type Fare = {
  vehicle: Kind;
  amount: number;
  zone: string;
  unit: Unit;
  units: number;
  rate?: number;
  eta: number;
  route: { line: string; meters: number; seconds: number };
};
export type Quote = {
  id: string;
  from: Point;
  via: Point[];
  to: Point;
  expires: number;
  options: Fare[];
  /** Priced for a parcel, which costs a bit more per km than a ride */
  parcel: boolean;
};
export type Ride = {
  id: string;
  rider: string;
  customer: string;
  driver?: { name: string; plate: string; rating: Rating };
  passenger: string;
  passengerRating?: Rating;
  /** Stars the rider gave the customer, hidden from the customer */
  guest?: number;
  driverPhone?: string;
  passengerPhone?: string;
  from: Point;
  via: Point[];
  to: Point;
  created: number;
  updated: number;
  fare: Fare;
  status: string;
  parcel: boolean;
  /** Phone of whoever gets the parcel, empty if the sender gave none */
  receiver?: string;
  invited?: number;

  radius: number;
  expires: number;
  position?: Point;
  away?: { km: number; min: number };
  pin?: string;
  rating: number;
  reason: string;
  issue: string;
  resolved: boolean;
};
export type Payment = {
  id: string;
  amount: number;
  paid: boolean;
  user: string;
  created: number;
  payer: string;
  ride: string;
  state: string;
  days: number;
  order: string;
  paid_at: number;
  /** The auto-pay a pass belongs to: its own ID on the first payment, empty if paid by hand */
  sub: string;
  /** Where to pay an open fare, only for the person who owes it */
  upi?: string;
  payee?: string;
  /** A pass the rider says they paid by hand, until an admin has checked */
  claimed?: boolean;
};
export type Unit = "km" | "hour" | "day";
export type Zone = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius: number;
  enabled: boolean;
  prices: number[][];
  /** Per km for a parcel by Bike, Auto and Cab */
  parcel: number[];
  periods: { day: number; start: number; end: number; rates: number[] }[];
};
export type Settings = {
  zones: Zone[];
  zones_rev: number;
  confirm_seconds: number;
  pickup_speed: number;
  min_eta: number;
  trial: number;
  interval: number;
  steps: number[];
  quote_ttl: number;
  vehicles: Kind[];
  bookings: boolean;
  message: string;
  help: string;
  /** Where riders pay their pass by hand. Empty means auto-pay */
  upi: string;
};
export type Board = {
  settings: Settings;
  now: number;
  me: User;
  nearby: (Point & { vehicle: Kind })[];
  users: User[];
  rides: Ride[];
  days: number;
  price: number;
  payment?: Payment;
  payments: Payment[];
  /** Admin only. Money is [ever, today] */
  totals?: {
    fares: number[];
    passes: number[];
    today: Record<string, number>;
    autopay: number;
  };
};
export type Ask = (data: Record<string, unknown>) => Promise<any>;
export type Need = {
  id: "location" | "alerts" | "overlay" | "battery";
  title: string;
  why: string;
  ok: boolean;
  fix: () => unknown;
};
export type Client = {
  demo: boolean;
  ask: Ask;
  logout?: () => void;
  /** The first screen is there. A ride request on it must show at once */
  ready?: (request: boolean) => void;
  /** Address of the server's own pages; the offline demo has none */
  site?: string;
  support?: string;
  watch?: (on: (p: Point) => void, fail: () => void) => Promise<() => void>;
  locate?: () => Promise<Point>;
  /** The address of a point on the map, empty if there is none */
  name?: (p: Point) => Promise<string>;
  initialRider?: boolean;
  preview?: boolean;
  enable?: () => Promise<string>;
  /** What a rider's phone must allow so that no request is missed */
  needs?: () => Promise<Need[]>;
};
export const places: Point[] = [
  {
    label: "Sector 15",
    address: "Main Market, Hisar",
    lat: 29.137,
    lng: 75.73,
  },
  {
    label: "Hisar Junction",
    address: "Railway Road, Hisar",
    lat: 29.159,
    lng: 75.711,
  },
  {
    label: "Town Park",
    address: "Delhi Road, Hisar",
    lat: 29.145,
    lng: 75.727,
  },
  {
    label: "PLA Market",
    address: "Police Line Area, Hisar",
    lat: 29.14,
    lng: 75.716,
  },
  {
    label: "Bus Stand",
    address: "Sirsa Road, Hisar",
    lat: 29.169,
    lng: 75.735,
  },
  {
    label: "Agroha Medical College",
    address: "Agroha, Haryana",
    lat: 29.324,
    lng: 75.627,
  },
];
/** The part of an address people say: "2055, Main Road, Sector 1, Hisar" is known as "2055, Main Road" */
export function brief(label: string) {
  const parts = label.split(/,\s*/);
  const named = parts.findIndex((x) => /\p{L}{3}/u.test(x));
  return parts.slice(0, Math.max(0, named) + 1).join(", ");
}
export async function nameOf(client: Client, p: Point) {
  if (client.name) {
    const label = await client.name(p).catch(() => "");
    return label || "Pinned location";
  }
  const far = (x: Point) => Math.hypot(x.lat - p.lat, x.lng - p.lng);
  const near = places.reduce((a, b) => (far(b) < far(a) ? b : a));
  return (far(near) < 0.001 ? "" : "Near ") + near.label;
}
/** Opens any UPI app with the payee and the exact amount filled in */
export const upiLink = (
  upi: string,
  name: string,
  amount: number,
  note = "Rydkro ride",
) =>
  `upi://pay?pa=${upi}&pn=${encodeURIComponent(name)}&am=${amount}.00&cu=INR&tn=${encodeURIComponent(note)}`;
export const active = (r: Ride) =>
  [
    "searching",
    "offered",
    "confirming",
    "accepted",
    "arrived",
    "started",
  ].includes(r.status);
export function km(f: Fare) {
  return (f.route.meters / 1000).toFixed(1) + " km";
}
export function mins(f: Fare) {
  return Math.max(1, Math.round(f.route.seconds / 60)) + " min";
}
export function date(t: number) {
  return new Date(t * 1000).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}
/** Without the year while it is this one */
export function day(t: number) {
  return date(t).replace(" " + new Date().getFullYear(), "");
}
export function clock(t: number) {
  return new Date(t * 1000).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
export const OFFLINE = "No internet. Check your connection and try again.";
export const SLOW = "Your connection is too slow right now. Try again.";
export function post(base: string, token: string = "", path = "action"): Ask {
  return async (data) => {
    const ctrl = new AbortController(),
      // A waiting request is answered when something changes, or at the end of the wait
      timer = setTimeout(
        () => ctrl.abort(),
        data.wait ? (Number(data.wait) + 8) * 1000 : 18000,
      );
    try {
      const r = await fetch(base + "/api/" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(data),
        signal: ctrl.signal,
      }).catch(() => {
        throw Error(ctrl.signal.aborted ? SLOW : OFFLINE);
      });
      // A proxy answers with a web page while the server restarts
      const v = await r
        .json()
        .catch(() => ({ error: "Service unavailable. Retry shortly." }));
      if (!r.ok || v.error) throw Error(v.error || "Request failed");
      return v;
    } finally {
      clearTimeout(timer);
    }
  };
}
export function decode(line: string) {
  let index = 0,
    lat = 0,
    lng = 0;
  const points = [];
  function read() {
    let b = 0,
      v = 0,
      bits = 0;
    do {
      b = line.charCodeAt(index++) - 63;
      v |= (b & 31) << bits;
      bits += 5;
    } while (b >= 32);
    return v & 1 ? ~(v >> 1) : v >> 1;
  }
  while (index < line.length) {
    lat += read();
    lng += read();
    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}
export type MapStage = "location" | "route" | "search" | "pickup" | "trip";
export type MapProps = {
  stage: MapStage;
  radius?: number;
  top: number;
  vehicle?: Kind;
  overview: boolean;
  demo: boolean;
  from?: Point;
  via?: Point[];
  to?: Point;
  nearby: Board["nearby"];
  driver?: Point;
  rider: boolean;
  line?: string;
  reset: number;
  pick?: (p: Point) => void;
};
export type PinProps = {
  demo: boolean;
  start: Point;
  move: (lat: number, lng: number) => void;
};
