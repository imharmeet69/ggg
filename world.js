// Deterministic forest world shared by server and client.
// Terrain heights, rivers, trees, rocks, sheds and collision helpers.

export const MAP_HALF = 200;          // map spans -200..200 on X and Z
export const PLAY_HALF = 188;         // players are clamped inside this
export const WATER_LEVEL = 0;
export const FLOAT_Y = -0.7;          // lowest a cat's feet go when wading/floating
const MAP_SEED = 7331;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, z, seed) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < 4; o++) {
    s += valueNoise(x * f, z * f, seed + o * 17) * amp;
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return s / norm;
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- Rivers ----------
const RIVER_DEFS = [
  { name: 'Big Splash River', w: 6, pts: [[-60, -215], [-35, -150], [-72, -85], [-25, -25], [12, 35], [-28, 100], [5, 160], [45, 215]] },
  { name: 'Tickle Creek', w: 4.5, pts: [[-215, 65], [-150, 42], [-100, 72], [-55, 40], [-5, 30]] },
  { name: 'Drizzle Brook', w: 4, pts: [[215, -40], [160, -55], [128, -85], [110, -90]] },
];
export const PONDS = [{ name: 'Purr Pond', x: 110, z: -95, r: 16 }];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export const RIVERS = RIVER_DEFS.map((r) => {
  const pts = r.pts;
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < 12; s++) {
      const t = s / 12;
      out.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return { name: r.name, w: r.w, path: out };
});

// Points inside the water, used by bots to find a place to refill.
export const RIVER_POINTS = [];
for (const r of RIVERS) for (let i = 0; i < r.path.length; i += 3) {
  const [x, z] = r.path[i];
  if (Math.abs(x) < PLAY_HALF - 5 && Math.abs(z) < PLAY_HALF - 5) RIVER_POINTS.push([x, z]);
}
for (const p of PONDS) RIVER_POINTS.push([p.x, p.z]);

function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}

// Signed distance to water edge (negative = in water).
function waterDistRaw(x, z) {
  let best = 1e9;
  for (const r of RIVERS) {
    const p = r.path;
    for (let i = 0; i < p.length - 1; i++) {
      const d = distSeg(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]) - r.w;
      if (d < best) best = d;
    }
  }
  for (const p of PONDS) {
    const d = Math.hypot(x - p.x, z - p.z) - p.r;
    if (d < best) best = d;
  }
  return best;
}

// ---------- Points of interest ----------
export const POIS = [
  { name: 'Whisker Woods', x: -140, z: -130, r: 18 },
  { name: 'Yarn Ridge', x: 130, z: 140, r: 18 },
  { name: 'Fishbone Falls', x: 10, z: -95, r: 16 },
  { name: 'Purr Pond', x: 132, z: -118, r: 12 },
  { name: 'Scratchpost Camp', x: 65, z: 45, r: 20 },
  { name: 'Mouse Meadow', x: -125, z: 140, r: 22 },
  { name: 'Catnip Cabins', x: 145, z: 10, r: 18 },
  { name: 'Tuna Town', x: -150, z: -25, r: 20 },
  { name: 'Hairball Hollow', x: 40, z: -160, r: 16 },
  { name: 'Snooze Hill', x: -40, z: 150, r: 16 },
];

// ---------- Height field ----------
function heightRaw(x, z, wd) {
  const n = fbm(x * 0.012 + 50, z * 0.012 + 50, MAP_SEED);
  let h = 1.2 + Math.pow(n, 1.6) * 13;
  // flatten POIs a bit
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 10) {
      const t = smoothstep(p.r + 10, p.r * 0.5, d);
      const flat = 1.2 + Math.pow(fbm(p.x * 0.012 + 50, p.z * 0.012 + 50, MAP_SEED), 1.6) * 13;
      h = h + (flat - h) * t;
    }
  }
  // mountains at the edges
  const e = Math.max(Math.abs(x), Math.abs(z));
  if (e > 165) h += Math.pow(e - 165, 2) * 0.06;
  // carve rivers
  if (wd < 0) h = Math.max(-1.7, -0.45 + wd * 0.3);
  else h = -0.45 + (h + 0.45) * smoothstep(0, 9, wd);
  return h;
}

const GRID = 2 * MAP_HALF + 1;
let heights = null, waterDist = null;

export function initWorld() {
  if (heights) return;
  heights = new Float32Array(GRID * GRID);
  waterDist = new Float32Array(GRID * GRID);
  for (let iz = 0; iz < GRID; iz++) {
    for (let ix = 0; ix < GRID; ix++) {
      const x = ix - MAP_HALF, z = iz - MAP_HALF;
      const wd = waterDistRaw(x, z);
      waterDist[iz * GRID + ix] = wd;
      heights[iz * GRID + ix] = heightRaw(x, z, wd);
    }
  }
  buildObstacles();
}

function sampleGrid(arr, x, z) {
  const fx = Math.max(0, Math.min(GRID - 1.001, x + MAP_HALF));
  const fz = Math.max(0, Math.min(GRID - 1.001, z + MAP_HALF));
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz;
  const i = iz * GRID + ix;
  const a = arr[i], b = arr[i + 1], c = arr[i + GRID], d = arr[i + GRID + 1];
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

export const heightAt = (x, z) => sampleGrid(heights, x, z);
export const waterDistAt = (x, z) => sampleGrid(waterDist, x, z);
export const groundY = (x, z) => Math.max(heightAt(x, z), FLOAT_Y);
export const inWater = (x, z) => heightAt(x, z) < -0.2;

// ---------- Obstacles (trees, rocks, shed posts, crates) ----------
// Every obstacle is a vertical cylinder: { x, z, r, y0, h, kind }
export const TREES = [];
export const ROCKS = [];
export const BUSHES = [];
export const SHEDS = [];
export const CRATES = [];
export const OBSTACLES = [];
const CELL = 10;
const grid = new Map();

function addObstacle(o) {
  OBSTACLES.push(o);
  const minx = Math.floor((o.x - o.r) / CELL), maxx = Math.floor((o.x + o.r) / CELL);
  const minz = Math.floor((o.z - o.r) / CELL), maxz = Math.floor((o.z + o.r) / CELL);
  for (let cx = minx; cx <= maxx; cx++) for (let cz = minz; cz <= maxz; cz++) {
    const k = cx * 1000 + cz;
    let a = grid.get(k);
    if (!a) grid.set(k, (a = []));
    a.push(o);
  }
}

function nearPoi(x, z, pad) {
  for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.r + pad) return true;
  return false;
}

function buildObstacles() {
  const rnd = mulberry32(MAP_SEED * 3 + 1);
  // Sheds at POIs: open huts with 4 posts and a roof.
  for (const p of POIS) {
    if (p.name === 'Purr Pond') continue;
    const count = 2;
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const d = p.r * 0.45;
      const x = p.x + Math.cos(a + i * Math.PI) * d, z = p.z + Math.sin(a + i * Math.PI) * d;
      if (waterDistRaw(x, z) < 4) continue;
      const w = 6, l = 5, rot = rnd() * Math.PI;
      const y = heightRaw(x, z, waterDistRaw(x, z));
      const shed = { x, z, w, l, rot, y, color: Math.floor(rnd() * 4) };
      SHEDS.push(shed);
      const c = Math.cos(rot), s = Math.sin(rot);
      for (const [px, pz] of [[-w / 2, -l / 2], [w / 2, -l / 2], [-w / 2, l / 2], [w / 2, l / 2]]) {
        addObstacle({ x: x + px * c - pz * s, z: z + px * s + pz * c, r: 0.25, y0: y - 1, h: 4, kind: 'post' });
      }
      // crates beside the shed
      for (let k = 0; k < 2; k++) {
        const ca = rnd() * Math.PI * 2;
        const cx = x + Math.cos(ca) * 5.5, cz = z + Math.sin(ca) * 5.5;
        if (waterDistRaw(cx, cz) < 2) continue;
        const cy = heightRaw(cx, cz, waterDistRaw(cx, cz));
        const crate = { x: cx, z: cz, r: 0.75, y0: cy - 0.5, h: 1.8, kind: 'crate', rot: rnd() * Math.PI, s: 1.1 };
        CRATES.push(crate); addObstacle(crate);
      }
    }
  }
  // Trees on a jittered grid.
  const step = 6.5;
  for (let gx = -MAP_HALF; gx < MAP_HALF; gx += step) {
    for (let gz = -MAP_HALF; gz < MAP_HALF; gz += step) {
      const x = gx + rnd() * step, z = gz + rnd() * step;
      const density = fbm(x * 0.02, z * 0.02, MAP_SEED + 99);
      const r1 = rnd();
      if (r1 > density * 1.25) continue;
      const wd = waterDistRaw(x, z);
      if (wd < 3.5) continue;
      if (nearPoi(x, z, -2)) continue;
      const e = Math.max(Math.abs(x), Math.abs(z));
      if (e > 196) continue;
      const scale = 0.8 + rnd() * 0.7;
      const type = rnd() < 0.62 ? 'pine' : 'round';
      const y = heightRaw(x, z, wd);
      const t = { x, z, r: 0.45 * scale, y0: y - 1, h: 9 * scale, kind: 'tree', type, scale, rot: rnd() * 6.28, hue: rnd() };
      TREES.push(t); addObstacle(t);
    }
  }
  // Rocks
  for (let i = 0; i < 170; i++) {
    const x = (rnd() * 2 - 1) * 190, z = (rnd() * 2 - 1) * 190;
    const wd = waterDistRaw(x, z);
    if (wd < -1 || nearPoi(x, z, -4)) continue;
    const s = 0.6 + rnd() * 1.6;
    const y = heightRaw(x, z, wd);
    const r = { x, z, r: s * 0.95, y0: y - 1, h: s * 1.6, kind: 'rock', s, rot: rnd() * 6.28 };
    ROCKS.push(r); addObstacle(r);
  }
  // Bushes (no collision, give cover)
  for (let i = 0; i < 650; i++) {
    const x = (rnd() * 2 - 1) * 192, z = (rnd() * 2 - 1) * 192;
    const wd = waterDistRaw(x, z);
    if (wd < 1.5) continue;
    BUSHES.push({ x, z, y: heightRaw(x, z, wd), s: 0.7 + rnd() * 0.9, hue: rnd() });
  }
}

export function obstaclesNear(x, z, rad = 2) {
  const out = [];
  const minx = Math.floor((x - rad) / CELL), maxx = Math.floor((x + rad) / CELL);
  const minz = Math.floor((z - rad) / CELL), maxz = Math.floor((z + rad) / CELL);
  for (let cx = minx; cx <= maxx; cx++) for (let cz = minz; cz <= maxz; cz++) {
    const a = grid.get(cx * 1000 + cz);
    if (a) for (const o of a) if (!out.includes(o)) out.push(o);
  }
  return out;
}

// Push a position out of obstacles and keep it in the map. Mutates pos {x,y,z}.
export function resolveCollision(pos, radius) {
  for (const o of obstaclesNear(pos.x, pos.z, radius + 1.5)) {
    if (pos.y > o.y0 + o.h) continue;
    const dx = pos.x - o.x, dz = pos.z - o.z;
    const d = Math.hypot(dx, dz);
    const min = o.r + radius;
    if (d < min) {
      if (d < 1e-4) { pos.x += min; continue; }
      pos.x = o.x + (dx / d) * min;
      pos.z = o.z + (dz / d) * min;
    }
  }
  pos.x = Math.max(-PLAY_HALF, Math.min(PLAY_HALF, pos.x));
  pos.z = Math.max(-PLAY_HALF, Math.min(PLAY_HALF, pos.z));
  return pos;
}

// Is a point inside a solid obstacle (for projectiles)?
export function pointBlocked(x, y, z) {
  if (y < heightAt(x, z) - 0.05) return 'ground';
  for (const o of obstaclesNear(x, z, 1)) {
    if (y < o.y0 || y > o.y0 + o.h) continue;
    // tree canopies are bigger than trunks
    let r = o.r;
    if (o.kind === 'tree' && y > o.y0 + o.h * 0.35) r = o.r * 3.2 * (1 - (y - o.y0 - o.h * 0.35) / (o.h * 0.75));
    if (r > 0 && (x - o.x) ** 2 + (z - o.z) ** 2 < r * r) return o.kind;
  }
  return null;
}

// Line of sight between two points (used by bots).
export function lineOfSight(ax, ay, az, bx, by, bz) {
  const d = Math.hypot(bx - ax, by - ay, bz - az);
  const n = Math.ceil(d / 1.2);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (pointBlocked(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

export function poiNameAt(x, z) {
  let best = null, bd = 1e9;
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < bd) { bd = d; best = p; }
  }
  return bd < 45 ? best.name : 'The Forest';
}
