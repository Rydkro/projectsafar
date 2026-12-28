// Our own 3D models: the box in app/assets/parcel.webp, and a bike, auto and cab to fall back on
// if the ones named in ThirdParty.txt may not be used.
// Needs `three`. Bundle with esbuild, open in a browser and call render("bike", 1600, 1280),
// then shrink the picture to 400x320 and save it as WebP.
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
const mat = (color, o = {}) =>
  new T.MeshPhysicalMaterial({
    color,
    roughness: 0.38,
    clearcoat: 0.7,
    clearcoatRoughness: 0.18,
    ...o,
  });
const C = {
  saffron: mat("#ff4a00"),
  yellow: mat("#ffa800"),
  green: mat("#04804a"),
  dark: mat("#20242d", { roughness: 0.6, clearcoat: 0.2 }),
  tyre: mat("#1b1d24", { roughness: 0.8, clearcoat: 0 }),
  rim: mat("#d9dee6", { metalness: 0.55, roughness: 0.25 }),
  steel: mat("#aab2bf", { metalness: 0.7, roughness: 0.28 }),
  glass: mat("#24405e", { roughness: 0.08, metalness: 0.15, clearcoat: 1 }),
  white: mat("#ffffff"),
  lamp: mat("#fff6d8", { emissive: "#ffe9a8", emissiveIntensity: 0.55 }),
  red: mat("#e0202c", { emissive: "#a00010", emissiveIntensity: 0.4 }),
  seat: mat("#2a2d37", { roughness: 0.65, clearcoat: 0.15 }),
  card: mat("#d1904c", { roughness: 0.8, clearcoat: 0 }),
  card2: mat("#bd7a38", { roughness: 0.85, clearcoat: 0 }),
  cream: mat("#fff1dc"),
};
const add = (g, geo, m, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
  const x = new T.Mesh(geo, m);
  x.position.set(...p);
  x.rotation.set(...r);
  x.scale.set(...s);
  x.castShadow = x.receiveShadow = true;
  g.add(x);
  return x;
};
const box = (x, y, z, r = 0.08) =>
  new RoundedBoxGeometry(x, y, z, 6, Math.min(r, x / 2.01, y / 2.01, z / 2.01));
const cyl = (r, h, r2 = r) => new T.CylinderGeometry(r2, r, h, 40);
const ball = (r) => new T.SphereGeometry(r, 40, 28);
// side outline [x,y,corner radius] pushed out to a width, with soft edges
function outline(pts) {
  const s = new T.Shape(),
    n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y, r = 0] = pts[i],
      a = pts[(i + n - 1) % n],
      b = pts[(i + 1) % n];
    const da = Math.hypot(a[0] - x, a[1] - y),
      db = Math.hypot(b[0] - x, b[1] - y),
      ra = Math.min(r, da / 2.05),
      rb = Math.min(r, db / 2.05);
    const p = [x + ((a[0] - x) / da) * ra, y + ((a[1] - y) / da) * ra],
      q = [x + ((b[0] - x) / db) * rb, y + ((b[1] - y) / db) * rb];
    i ? s.lineTo(...p) : s.moveTo(...p);
    s.quadraticCurveTo(x, y, ...q);
  }
  s.closePath();
  return s;
}
function side(pts, width, bevel = 0.07, holes = [], taper) {
  const sh = outline(pts);
  holes.forEach((h) => sh.holes.push(h));
  const g = new T.ExtrudeGeometry(sh, {
    depth: width - 2 * bevel,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 7,
    curveSegments: 26,
  });
  g.translate(0, 0, -(width / 2 - bevel));
  if (taper) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++)
      p.setZ(i, p.getZ(i) * (1 - taper[1] * Math.max(0, p.getY(i) - taper[0])));
  }
  return toCreasedNormals(g, 0.7);
}
const tube = (pts, r) =>
  new T.TubeGeometry(
    new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))),
    60,
    r,
    16,
  );
function wheel(g, x, z, r, w, dish = 0.62) {
  const a = [];
  const h = w / 2,
    e = w * 0.32;
  for (let i = 0; i <= 10; i++) {
    const t = ((i / 10) * Math.PI) / 2;
    a.push(new T.Vector2(r - e + e * Math.sin(t), -h + e - e * Math.cos(t)));
  }
  for (let i = 0; i <= 10; i++) {
    const t = ((i / 10) * Math.PI) / 2;
    a.push(new T.Vector2(r - e + e * Math.cos(t), h - e + e * Math.sin(t)));
  }
  a.unshift(new T.Vector2(r * dish, -h));
  a.push(new T.Vector2(r * dish, h));
  a.push(new T.Vector2(r * dish, -h));
  add(g, new T.LatheGeometry(a, 60), C.tyre, [x, r, z], [Math.PI / 2, 0, 0]);
  add(g, cyl(r * dish, w * 0.72), C.rim, [x, r, z], [Math.PI / 2, 0, 0]);
  for (const q of [-1, 1]) {
    add(g, new T.TorusGeometry(r * dish * 0.93, r * 0.055, 14, 50), C.steel, [
      x,
      r,
      z + q * w * 0.36,
    ]);
    add(
      g,
      cyl(r * 0.2, 0.04),
      C.dark,
      [x, r, z + q * w * 0.38],
      [Math.PI / 2, 0, 0],
    );
    for (let i = 0; i < 5; i++) {
      const t = (i / 5) * Math.PI * 2 + 0.3;
      add(
        g,
        box(r * dish * 0.62, r * 0.12, 0.03, 0.01),
        C.dark,
        [
          x + Math.cos(t) * r * dish * 0.55,
          r + Math.sin(t) * r * dish * 0.55,
          z + q * w * 0.362,
        ],
        [0, 0, t],
      );
    }
  }
}
function cab() {
  const g = new T.Group(),
    W = 1.5;
  const arch = (x) => {
    const h = new T.Path();
    h.absarc(x, 0.36, 0.43, 0, Math.PI * 2);
    return h;
  };
  // body with the wheels let in
  add(
    g,
    side(
      [
        [-1.62, 0.3, 0.12],
        [-1.68, 0.82, 0.2],
        [-1.5, 1.0, 0.15],
        [-0.95, 1.04, 0.1],
        [0.72, 1.02, 0.1],
        [1.5, 0.88, 0.22],
        [1.68, 0.62, 0.16],
        [1.64, 0.28, 0.12],
      ],
      W,
      0.11,
    ),
    C.yellow,
  );
  for (const x of [-1.0, 1.02])
    for (const z of [-1, 1]) {
      add(
        g,
        cyl(0.43, 0.1),
        C.dark,
        [x, 0.4, z * (W / 2 - 0.035)],
        [Math.PI / 2, 0, 0],
      );
      wheel(g, x, z * (W / 2 - 0.08), 0.36, 0.3);
    }
  add(
    g,
    side(
      [
        [-1.32, 0.92, 0.05],
        [-0.98, 1.5, 0.2],
        [0.22, 1.5, 0.24],
        [0.86, 0.92, 0.05],
      ],
      W - 0.12,
      0.08,
      [],
      [0.95, 0.3],
    ),
    C.glass,
  );
  add(
    g,
    side(
      [
        [-1.04, 1.45, 0.05],
        [-0.9, 1.6, 0.16],
        [0.12, 1.6, 0.18],
        [0.3, 1.45, 0.05],
      ],
      W - 0.28,
      0.07,
    ),
    C.yellow,
  );
  // pillars
  for (const z of [-1, 1]) {
    const y = 1.21,
      zz = z * (W / 2 - 0.115),
      lean = -z * 0.27;
    add(g, box(0.1, 0.62, 0.07, 0.03), C.yellow, [-0.36, y, zz], [lean, 0, 0]);
    add(
      g,
      box(0.1, 0.64, 0.07, 0.03),
      C.yellow,
      [0.58, 1.18, zz],
      [lean, 0, 0.83],
    );
    add(
      g,
      box(0.13, 0.66, 0.07, 0.03),
      C.yellow,
      [-1.13, y, zz],
      [lean, 0, -0.53],
    );
    add(g, box(0.16, 0.05, 0.05, 0.02), C.dark, [-0.1, 0.86, (z * W) / 2]);
    add(g, box(0.16, 0.05, 0.05, 0.02), C.dark, [-0.85, 0.86, (z * W) / 2]);
    add(g, box(0.16, 0.13, 0.14, 0.05), C.yellow, [
      0.62,
      1.06,
      z * (W / 2 + 0.04),
    ]);
    // black and white squares
    for (let i = 0; i < 10; i++)
      for (let k = 0; k < 2; k++)
        add(g, box(0.1, 0.075, 0.02, 0.005), (i + k) % 2 ? C.dark : C.white, [
          -0.52 + i * 0.1,
          0.66 + k * 0.075,
          z * (W / 2 + 0.003),
        ]);
    add(
      g,
      ball(0.15),
      C.lamp,
      [1.5, 0.7, z * 0.5],
      [0, 0, 0],
      [0.9, 0.75, 1.15],
    );
    add(g, box(0.08, 0.15, 0.26, 0.04), C.red, [-1.66, 0.76, z * 0.52]);
  }
  add(g, box(0.1, 0.16, 0.6, 0.05), C.dark, [1.63, 0.6, 0]);
  add(g, box(0.16, 0.14, W - 0.08, 0.07), C.dark, [1.6, 0.36, 0]);
  add(g, box(0.16, 0.14, W - 0.08, 0.07), C.dark, [-1.62, 0.38, 0]);
  add(g, box(0.24, 0.2, 0.62, 0.07), C.white, [-0.36, 1.7, 0]);
  add(g, box(0.26, 0.08, 0.5, 0.02), C.saffron, [-0.36, 1.7, 0]);
  return g;
}
function auto() {
  const g = new T.Group(),
    W = 1.42;
  wheel(g, -0.95, -W / 2 + 0.12, 0.34, 0.22);
  wheel(g, -0.95, W / 2 - 0.12, 0.34, 0.22);
  wheel(g, 1.12, 0, 0.34, 0.24);
  // floor, rear body, front cowl
  add(
    g,
    side(
      [
        [-1.42, 0.42, 0.08],
        [-1.46, 1.06, 0.1],
        [-0.5, 1.06, 0.1],
        [-0.42, 0.62, 0.1],
        [0.55, 0.62, 0.1],
        [0.7, 0.42, 0.06],
      ],
      W,
      0.07,
    ),
    C.green,
  );
  for (const z of [-1, 1])
    add(
      g,
      cyl(0.42, 0.05),
      C.dark,
      [-0.95, 0.42, z * (W / 2 - 0.015)],
      [Math.PI / 2, 0, 0],
    );
  wheel(g, -0.95, W / 2 - 0.07, 0.34, 0.2);
  add(
    g,
    side(
      [
        [0.42, 0.44, 0.06],
        [0.5, 1.2, 0.1],
        [0.98, 1.22, 0.18],
        [1.32, 0.86, 0.2],
        [1.3, 0.6, 0.1],
        [0.85, 0.55, 0.1],
      ],
      W - 0.12,
      0.12,
      [],
      [0.2, 0.12],
    ),
    C.green,
  );
  add(
    g,
    side(
      [
        [0.72, 0.52, 0.1],
        [0.86, 0.82, 0.12],
        [1.36, 0.82, 0.2],
        [1.56, 0.5, 0.08],
        [1.42, 0.5, 0.06],
        [1.28, 0.68, 0.12],
        [0.98, 0.68, 0.12],
        [0.86, 0.5, 0.06],
      ],
      0.36,
      0.05,
    ),
    C.green,
  );
  // seats
  add(g, box(0.5, 0.16, W - 0.26, 0.07), C.seat, [-0.62, 0.98, 0]);
  add(
    g,
    box(0.16, 0.62, W - 0.26, 0.07),
    C.seat,
    [-1.05, 1.3, 0],
    [0, 0, 0.12],
  );
  add(g, box(0.32, 0.14, 0.56, 0.06), C.seat, [0.16, 0.92, 0]);
  add(g, box(0.2, 0.3, 0.4, 0.05), C.dark, [0.14, 0.74, 0]);
  // hood: back, sides and roof
  add(
    g,
    side(
      [
        [-1.46, 1.02, 0.06],
        [-1.42, 1.92, 0.3],
        [-1.1, 2.08, 0.2],
        [0.62, 2.12, 0.2],
        [0.86, 1.98, 0.08],
        [0.82, 1.9, 0.03],
        [0.5, 1.93, 0.1],
        [-0.42, 1.9, 0.16],
        [-0.72, 1.7, 0.2],
        [-0.76, 1.02, 0.06],
      ],
      W + 0.02,
      0.08,
    ),
    C.yellow,
  );
  // open inside behind the side canvas
  const post = (a, b, r = 0.035, m = C.dark) =>
    add(
      g,
      tube(
        [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b],
        r,
      ),
      m,
    );
  for (const z of [-1, 1]) {
    post([0.98, 1.18, z * 0.56], [0.74, 1.96, z * 0.6], 0.045);
    post(
      [-0.44, 1.04, z * (W / 2 - 0.05)],
      [-0.44, 1.92, z * (W / 2 - 0.05)],
      0.03,
    );
  }
  post([0.74, 1.95, -0.6], [0.74, 1.95, 0.6], 0.045);
  post([0.98, 1.19, -0.56], [0.98, 1.19, 0.56], 0.04);
  const w = add(
    g,
    box(0.03, 0.8, 1.12, 0.012),
    new T.MeshPhysicalMaterial({
      color: "#a9d4f5",
      roughness: 0.05,
      transparent: true,
      opacity: 0.55,
      clearcoat: 1,
    }),
    [0.865, 1.57, 0],
    [0, 0, 0.3],
  );
  w.castShadow = false;
  // lamp, stripe, bars
  add(g, cyl(0.15, 0.12), C.steel, [1.3, 1.0, 0], [0, 0, -Math.PI / 2 + 0.25]);
  add(g, ball(0.135), C.lamp, [1.35, 1.01, 0], [0, 0, 0], [0.45, 1, 1]);
  for (const z of [-1, 1]) {
    add(
      g,
      ball(0.07),
      mat("#ff8a00", { emissive: "#ff6a00", emissiveIntensity: 0.4 }),
      [1.2, 0.98, z * 0.46],
      [0, 0, 0],
      [0.6, 1, 1],
    );
    add(g, box(0.07, 0.16, 0.12, 0.03), C.red, [-1.46, 0.9, z * 0.52]);
    add(g, box(0.9, 0.07, 0.02, 0.01), C.yellow, [
      -0.97,
      0.93,
      z * (W / 2 + 0.004),
    ]);
    add(g, box(0.05, 0.16, 0.12, 0.03), C.dark, [0.92, 1.42, z * 0.74]);
  }
  post([0.62, 1.36, -0.3], [0.62, 1.36, 0.3], 0.035);
  post([0.74, 1.0, 0], [0.62, 1.36, 0], 0.04);
  return g;
}
function bike() {
  const g = new T.Group(),
    X = 1.02,
    R = 0.52;
  wheel(g, -X, 0, R, 0.3, 0.64);
  wheel(g, X, 0, R, 0.26, 0.64);
  for (const x of [-X, X])
    add(g, cyl(0.24, 0.31), C.steel, [x, R, 0], [Math.PI / 2, 0, 0]);
  const post = (a, b, r, m = C.steel) =>
    add(
      g,
      tube(
        [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b],
        r,
      ),
      m,
    );
  for (const z of [-1, 1]) {
    post([X, R, z * 0.2], [0.62, 1.5, z * 0.2], 0.05, C.steel);
    post([X - 0.1, R + 0.25, z * 0.2], [X, R, z * 0.2], 0.07, C.dark);
    post([-X, R, z * 0.2], [-0.2, 0.62, z * 0.17], 0.055, C.dark);
    post([-0.86, 0.72, z * 0.2], [-0.68, 1.12, z * 0.2], 0.055, C.saffron);
  }
  // engine
  add(g, box(0.62, 0.42, 0.36, 0.1), C.dark, [0.05, 0.58, 0]);
  add(g, cyl(0.17, 0.42), C.steel, [-0.1, 0.56, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 5; i++)
    add(
      g,
      box(0.4, 0.045, 0.4, 0.02),
      C.steel,
      [0.18, 0.82 + i * 0.07, 0],
      [0, 0, -0.18],
    );
  post([0.35, 0.55, 0.2], [-0.1, 0.36, 0.24], 0.06);
  add(
    g,
    tube(
      [
        [0.3, 0.8, 0.2],
        [0.42, 0.5, 0.22],
        [0.1, 0.34, 0.24],
        [-0.5, 0.42, 0.27],
      ],
      0.05,
    ),
    C.steel,
  );
  add(
    g,
    cyl(0.1, 0.75, 0.085),
    C.steel,
    [-0.85, 0.52, 0.29],
    [0, 0, Math.PI / 2 - 0.16],
  );
  add(
    g,
    cyl(0.065, 0.03),
    C.dark,
    [-1.225, 0.587, 0.29],
    [0, 0, Math.PI / 2 - 0.16],
  );
  // tank, side panel, seat and tail
  add(
    g,
    side(
      [
        [-0.22, 1.08, 0.12],
        [-0.14, 1.36, 0.2],
        [0.3, 1.52, 0.24],
        [0.64, 1.36, 0.16],
        [0.6, 1.1, 0.14],
        [0.2, 1.02, 0.2],
      ],
      0.5,
      0.19,
    ),
    C.saffron,
  );
  add(g, cyl(0.075, 0.04), C.steel, [0.26, 1.5, 0], [0, 0, 0.1]);
  add(
    g,
    side(
      [
        [0.2, 0.98, 0.05],
        [0.66, 1.16, 0.1],
        [0.78, 0.92, 0.12],
        [0.5, 0.6, 0.1],
        [0.38, 0.74, 0.08],
      ],
      0.5,
      0.09,
    ),
    C.saffron,
  );
  add(
    g,
    side(
      [
        [-0.72, 0.92, 0.08],
        [-0.66, 1.16, 0.1],
        [-0.14, 1.16, 0.06],
        [-0.06, 0.9, 0.1],
        [-0.35, 0.8, 0.1],
      ],
      0.36,
      0.09,
    ),
    C.saffron,
  );
  add(
    g,
    side(
      [
        [-1.12, 1.24, 0.1],
        [-1.16, 1.38, 0.08],
        [-0.62, 1.28, 0.2],
        [-0.2, 1.3, 0.1],
        [-0.14, 1.14, 0.08],
        [-0.6, 1.12, 0.15],
      ],
      0.42,
      0.1,
    ),
    C.seat,
  );
  add(
    g,
    side(
      [
        [-1.36, 1.34, 0.04],
        [-1.12, 1.3, 0.05],
        [-0.62, 1.16, 0.1],
        [-0.7, 1.02, 0.08],
        [-1.1, 1.12, 0.12],
      ],
      0.34,
      0.08,
    ),
    C.saffron,
  );
  add(g, box(0.08, 0.1, 0.22, 0.035), C.red, [-1.32, 1.27, 0]);
  // rear and front guards
  const guard = (x, a, b, m, r) => {
    const p = [];
    for (let i = 0; i <= 14; i++) {
      const t = a + ((b - a) * i) / 14;
      p.push([Math.cos(t) * r, Math.sin(t) * r]);
    }
    for (let i = 14; i >= 0; i--) {
      const t = a + ((b - a) * i) / 14;
      p.push([Math.cos(t) * (r + 0.05), Math.sin(t) * (r + 0.05)]);
    }
    add(g, side(p, 0.3, 0.02), m, [x, R, 0]);
  };
  guard(X, 0.5, 2.3, C.saffron, 0.57);
  guard(-X, 1.5, 3.0, C.dark, 0.57);
  // front: lamp, cowl, bars, mirrors
  add(
    g,
    side(
      [
        [0.6, 1.26, 0.08],
        [0.56, 1.6, 0.1],
        [0.74, 1.78, 0.06],
        [0.98, 1.42, 0.14],
        [0.92, 1.2, 0.12],
      ],
      0.42,
      0.13,
    ),
    C.saffron,
  );
  add(g, ball(0.17), C.lamp, [0.9, 1.38, 0], [0, 0, 0], [0.55, 0.95, 1.05]);
  add(
    g,
    side(
      [
        [0.6, 1.6, 0.05],
        [0.66, 1.92, 0.05],
        [0.72, 1.92, 0.04],
        [0.86, 1.6, 0.06],
      ],
      0.32,
      0.03,
    ),
    mat("#5b7f9f", { roughness: 0.08, transparent: true, opacity: 0.75 }),
  );
  add(
    g,
    tube(
      [
        [0.4, 1.62, 0.52],
        [0.54, 1.62, 0.3],
        [0.62, 1.56, 0],
        [0.54, 1.62, -0.3],
        [0.4, 1.62, -0.52],
      ],
      0.035,
    ),
    C.steel,
  );
  for (const z of [-1, 1]) {
    add(
      g,
      cyl(0.055, 0.24),
      C.dark,
      [0.41, 1.62, z * 0.5],
      [Math.PI / 2, 0, z * 0.35],
    );
    post([0.52, 1.62, z * 0.36], [0.56, 1.88, z * 0.48], 0.02, C.dark);
    add(
      g,
      ball(0.1),
      C.dark,
      [0.56, 1.92, z * 0.5],
      [0, 0, 0],
      [0.35, 0.8, 1.15],
    );
  }
  return g;
}
function parcel() {
  const g = new T.Group();
  add(g, box(1.9, 1.4, 1.5, 0.07), C.card, [0, 0.7, 0]);
  add(g, box(1.92, 0.05, 1.52, 0.02), C.card2, [0, 1.39, 0]);
  add(g, box(1.94, 0.055, 0.36, 0.02), C.saffron, [0, 1.395, 0]);
  for (const x of [-1, 1])
    add(g, box(0.03, 0.42, 0.36, 0.012), C.saffron, [x * 0.955, 1.21, 0]);
  add(g, box(0.62, 0.42, 0.02, 0.008), C.white, [0.42, 0.42, 0.755]);
  for (let i = 0; i < 3; i++)
    add(g, box(i == 2 ? 0.26 : 0.44, 0.045, 0.02, 0.008), C.dark, [
      i == 2 ? 0.27 : 0.36,
      0.53 - i * 0.1,
      0.764,
    ]);
  return g;
}
const make = { bike, auto, cab, parcel };
window.render = (name, w, h, o = {}) => {
  const r = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  r.setSize(w, h);
  r.toneMapping = T.NeutralToneMapping;
  r.toneMappingExposure = o.exp || 1.04;
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFShadowMap;
  const sc = new T.Scene(),
    pm = new T.PMREMGenerator(r);
  sc.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
  sc.environmentIntensity = 0.42;
  const key = new T.DirectionalLight("#fff6ea", 2.35);
  key.position.set(3.5, 5.2, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(4096, 4096);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
  key.shadow.radius = 6;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.02;
  sc.add(key);
  const rim = new T.DirectionalLight("#cfe2ff", 1.1);
  rim.position.set(-4, 3, -4);
  sc.add(rim);
  const g = make[name]();
  sc.add(g);
  const b = new T.Box3().setFromObject(g),
    c = b.getCenter(new T.Vector3()),
    z = b.getSize(new T.Vector3());
  // soft shadow on the ground
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const x = cv.getContext("2d"),
    q = x.createRadialGradient(128, 128, 20, 128, 128, 128);
  q.addColorStop(0, "rgba(14,18,28,.62)");
  q.addColorStop(0.55, "rgba(14,18,28,.34)");
  q.addColorStop(1, "rgba(14,18,28,0)");
  x.fillStyle = q;
  x.fillRect(0, 0, 256, 256);
  const m = new T.Mesh(
    new T.PlaneGeometry(z.x * 1.0, Math.max(z.z * 1.25, 0.95)),
    new T.MeshBasicMaterial({
      map: new T.CanvasTexture(cv),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.set(c.x, 0.004, c.z);
  sc.add(m);
  sc.updateMatrixWorld(true);
  const d = new T.Vector3(...(o.dir || [0.62, 0.52, 1])).normalize(),
    cam = new T.PerspectiveCamera(16, w / h, 0.1, 100);
  // fill the picture: fit the projected corners
  let dist = 16;
  for (let k = 0; k < 12; k++) {
    cam.position.copy(c).addScaledVector(d, dist);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    let mx = 0;
    const p = new T.Vector3();
    let lo = [9, 9],
      hi = [-9, -9];
    [g, m].forEach((q) =>
      q.traverse((n) => {
        if (!n.isMesh) return;
        if (n === m) {
          for (const [a, b] of [
            [-0.43, 0],
            [0.43, 0],
            [0, -0.4],
            [0, 0.4],
          ]) {
            p.set(a * z.x, b * Math.max(z.z * 1.25, 0.95), 0)
              .applyMatrix4(n.matrixWorld)
              .project(cam);
            lo = [Math.min(lo[0], p.x), Math.min(lo[1], p.y)];
            hi = [Math.max(hi[0], p.x), Math.max(hi[1], p.y)];
          }
          return;
        }
        const a = n.geometry.attributes.position;
        for (let i = 0; i < a.count; i += 5) {
          p.fromBufferAttribute(a, i).applyMatrix4(n.matrixWorld).project(cam);
          lo = [Math.min(lo[0], p.x), Math.min(lo[1], p.y)];
          hi = [Math.max(hi[0], p.x), Math.max(hi[1], p.y)];
        }
      }),
    );
    mx = Math.max((hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2) / (o.fill || 0.93);
    dist *= mx;
    const up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1),
      rt = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0),
      hh = Math.tan((8 * Math.PI) / 180) * dist;
    c.addScaledVector(rt, (((hi[0] + lo[0]) / 2) * hh * w) / h).addScaledVector(
      up,
      ((hi[1] + lo[1]) / 2) * hh,
    );
  }
  r.render(sc, cam);
  return r.domElement.toDataURL("image/png");
};
