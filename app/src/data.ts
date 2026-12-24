export type Point = {
  lat: number;
  lng: number;
  label: string;
  address?: string;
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
  vendor: string;

  until: number;
  online: boolean;
  pos: Point;
  seen: number;
  applied: number;
  licence: string;
  rating: Rating;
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
  to: Point;
  expires: number;
  options: Fare[];
};
export type Ride = {
  id: string;
  rider: string;
  customer: string;
  driver?: { name: string; plate: string; rating: Rating };
  passenger: string;
  driverPhone?: string;
  passengerPhone?: string;
  from: Point;
  to: Point;
  created: number;
  updated: number;
  fare: Fare;
  status: string;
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
  url?: string;
  payer: string;
  ride: string;
  state: string;
  days: number;
  order: string;
  utr: string;
  paid_at: number;
  settled_at: number;
  extra?: string[];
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
};
export type Ask = (data: Record<string, unknown>) => Promise<any>;
export type Client = {
  demo: boolean;
  ask: Ask;
  logout?: () => void;
  /** Address of the server's own pages; the offline demo has none */
  site?: string;
  support?: string;
  watch?: (on: (p: Point) => void, fail: () => void) => Promise<() => void>;
  locate?: () => Promise<Point>;
  initialRider?: boolean;
  preview?: boolean;
  enable?: () => Promise<string>;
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
export function clock(t: number) {
  return new Date(t * 1000).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
export function post(base: string, token: string = "", path = "action"): Ask {
  return async (data) => {
    const ctrl = new AbortController(),
      timer = setTimeout(() => ctrl.abort(), 18000);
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
        throw Error("No connection. Check your internet and try again.");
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
export type MapProps = {
  demo: boolean;
  from?: Point;
  to?: Point;
  nearby: Board["nearby"];
  driver?: Point;
  rider: boolean;
  line?: string;
  reset: number;
  pick?: (p: Point) => void;
};
