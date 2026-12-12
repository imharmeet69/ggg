// Deterministic maps shared by server and browser.
// Each map is its own world object: terrain, water, trees, rocks, huts and collision helpers.

export const WATER_LEVEL = 0;
export const FLOAT_Y = -0.7; // lowest a cat's feet go when wading/floating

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

// ---------- Map definitions ----------
// All maps are 240 x 240 (from -120 to 120).
export const MAPS = {
  forest: {
    name: 'Whisker Woods', emoji: '🌲', desc: 'Classic green forest with two rivers and a pond.',
    seed: 7331, half: 120, treeDensity: 1.25, pineRatio: 0.62, rocks: 70, bushes: 260, hills: 11,
    rivers: [
      { name: 'Big Splash River', w: 5, pts: [[-36, -130], [-21, -90], [-43, -51], [-15, -15], [7, 21], [-17, 60], [3, 96], [27, 130]] },
      { name: 'Tickle Creek', w: 3.8, pts: [[-130, 39], [-90, 25], [-60, 43], [-33, 24], [-3, 18]] },
    ],
    ponds: [{ name: 'Purr Pond', x: 66, z: -57, r: 11 }],
    pois: [
      { name: 'Fishbone Falls', x: 6, z: -60, r: 12 }, { name: 'Scratchpost Camp', x: 45, z: 30, r: 14 },
      { name: 'Mouse Meadow', x: -75, z: 84, r: 14 }, { name: 'Catnip Cabins', x: 85, z: 6, r: 12 },
      { name: 'Tuna Town', x: -84, z: -21, r: 14 }, { name: 'Whisker Hut', x: -70, z: -78, r: 12 },
      { name: 'Yarn Ridge', x: 72, z: 80, r: 12 }, { name: 'Purr Pond', x: 82, z: -76, r: 9, noHut: true },
    ],
    pal: { grassA: 0x7ccf4a, grassB: 0x5bb53b, poi: 0xa7d36a, sand: 0xe9d79a, mud: 0x8a6d45, rock: 0x9c9a8f, peak: 0xf4f7ff,
      water: 0x3aa8ee, skyTop: 0x4aa8ff, skyBottom: 0xd8f3ff, fog: 0xbfe8ff, pineH: 0.33, pineL: 0.3, roundH: 0.22, roundL: 0.45,
      autumn: 0.12, bushH: 0.27, trunk: 0x8a5a33, minimapGrass: [110, 190, 80] },
  },
  snow: {
    name: 'Frosty Pines', emoji: '❄️', desc: 'Snowy hills, pine trees and an icy lake. Hard to hide!',
    seed: 4242, half: 120, treeDensity: 1.0, pineRatio: 0.92, rocks: 110, bushes: 120, hills: 16,
    rivers: [{ name: 'Shiver Stream', w: 4.5, pts: [[130, -60], [80, -40], [40, -55], [0, -30], [-30, 5], [-70, 0], [-130, 25]] }],
    ponds: [{ name: 'Frozen Lake', x: 40, z: 55, r: 16 }],
    pois: [
      { name: 'Igloo Inn', x: -60, z: -70, r: 13 }, { name: 'Snowball Summit', x: 80, z: -90, r: 12 },
      { name: 'Mitten Market', x: -15, z: 40, r: 14 }, { name: 'Chilly Cabins', x: -85, z: 60, r: 14 },
      { name: 'Sled Station', x: 85, z: 5, r: 12 }, { name: 'Frozen Lake', x: 62, z: 75, r: 9, noHut: true },
      { name: 'Pawprint Pass', x: 10, z: -85, r: 12 },
    ],
    pal: { grassA: 0xf3f7ff, grassB: 0xdfe9f7, poi: 0xe8eefb, sand: 0xcfd9e6, mud: 0x7d8da3, rock: 0x8e96a3, peak: 0xffffff,
      water: 0x5cc6f2, skyTop: 0x7db7ff, skyBottom: 0xeaf4ff, fog: 0xe6f0ff, pineH: 0.42, pineL: 0.24, roundH: 0.3, roundL: 0.4,
      autumn: 0, bushH: 0.38, trunk: 0x6b4a33, snowCaps: true, minimapGrass: [235, 240, 250] },
  },
  autumn: {
    name: 'Pumpkin Hollow', emoji: '🍂', desc: 'Orange autumn trees, golden grass and two lakes.',
    seed: 9157, half: 120, treeDensity: 1.15, pineRatio: 0.3, rocks: 70, bushes: 220, hills: 10,
    rivers: [{ name: 'Leafy Brook', w: 3.8, pts: [[-40, 130], [-30, 80], [-50, 40], [-20, 0], [-35, -40], [-10, -80], [-25, -130]] }],
    ponds: [{ name: 'Cider Lake', x: 50, z: -30, r: 15 }, { name: 'Acorn Pond', x: -80, z: -60, r: 10 }],
    pois: [
      { name: 'Pumpkin Patch', x: 70, z: 60, r: 15 }, { name: 'Haystack Farm', x: 15, z: 35, r: 13 },
      { name: 'Scarecrow Hill', x: -80, z: 70, r: 13 }, { name: 'Maple Mill', x: 85, z: -85, r: 12 },
      { name: 'Cider Lake', x: 72, z: -12, r: 9, noHut: true }, { name: 'Hollow Hut', x: -75, z: -20, r: 12 },
      { name: 'Acorn Woods', x: 10, z: -95, r: 12 },
    ],
    pal: { grassA: 0xc9c45a, grassB: 0xa9b84a, poi: 0xd8c27a, sand: 0xe5cf95, mud: 0x7a5a3a, rock: 0x9a8f80, peak: 0xf0e6d8,
      water: 0x3f9fd8, skyTop: 0x6aa9e8, skyBottom: 0xffe9cf, fog: 0xf6e3c8, pineH: 0.3, pineL: 0.28, roundH: 0.07, roundL: 0.5,
      autumn: 0.6, bushH: 0.12, trunk: 0x6e4325, minimapGrass: [200, 190, 95] },
  },
  meadow: {
    name: 'Sunny Meadow', emoji: '🌼', desc: 'Wide open flower fields with small groves. Great for snipers.',
    seed: 2718, half: 120, treeDensity: 0.45, pineRatio: 0.35, rocks: 90, bushes: 420, hills: 8,
    rivers: [{ name: 'Daisy River', w: 5, pts: [[-130, -20], [-80, -35], [-40, -10], [0, -25], [40, 5], [85, -10], [130, 10]] }],
    ponds: [{ name: 'Lily Pond', x: -30, z: 70, r: 11 }],
    pois: [
      { name: 'Daisy Dairy', x: -70, z: -75, r: 13 }, { name: 'Butterfly Barn', x: 60, z: -70, r: 13 },
      { name: 'Picnic Point', x: 70, z: 60, r: 13 }, { name: 'Sunflower Sheds', x: -85, z: 35, r: 13 },
      { name: 'Lily Pond', x: -10, z: 88, r: 8, noHut: true }, { name: 'Clover Corner', x: 10, z: 30, r: 12 },
    ],
    pal: { grassA: 0x98dc5a, grassB: 0x7fcf48, poi: 0xc0e27a, sand: 0xf0dfa0, mud: 0x8a6d45, rock: 0xa6a397, peak: 0xf4f7ff,
      water: 0x45b3f0, skyTop: 0x3fa2ff, skyBottom: 0xe2f7ff, fog: 0xcdeeff, pineH: 0.33, pineL: 0.32, roundH: 0.24, roundL: 0.48,
      autumn: 0.05, bushH: 0.25, trunk: 0x8a5a33, flowers: true, minimapGrass: [140, 205, 90] },
  },
  // ----- v2.7 themed maps -----
  // theme: changes the ground and how props are drawn. Props are still the same obstacles
  // (trees, rocks, bushes, huts), so collision, line of sight, hiding and climbing work everywhere.
  kitchen: {
    name: 'Giant Kitchen', emoji: '🍳', desc: 'Tiny cats in a huge kitchen! Hide under giant tables. No rain indoors.',
    theme: 'kitchen', treeKind: 'table', rockKind: 'kitchen', bushKind: 'plant', climb: 'table', weathers: ['clear', 'fog', 'night'],
    seed: 5151, half: 120, treeDensity: 0.5, pineRatio: 0, rocks: 85, bushes: 90, hills: 0, boxes: 26,
    rivers: [{ name: 'Milk Spill', w: 3.6, pts: [[-130, -40], [-80, -30], [-45, -55], [-5, -35], [30, -50], [70, -20], [130, -35]] }],
    ponds: [{ name: 'Sink Puddle', x: -55, z: 60, r: 11 }, { name: 'Juice Drip', x: 70, z: 60, r: 7 }],
    pois: [
      { name: 'Fridge Fort', x: -85, z: -85, r: 14 }, { name: 'Toaster Town', x: 60, z: -85, r: 13 },
      { name: 'Cookie Jar', x: 0, z: 10, r: 14 }, { name: 'Oven Outpost', x: 85, z: 20, r: 13 },
      { name: 'Fruit Bowl', x: -80, z: 15, r: 13 }, { name: 'Cereal Corner', x: 15, z: 85, r: 13 },
      { name: 'Sink Puddle', x: -38, z: 78, r: 8, noHut: true },
    ],
    pal: { grassA: 0xfaf4e6, grassB: 0xc9a982, poi: 0xeadcc2, sand: 0xfffaf0, mud: 0xe8ecf5, rock: 0xd9573f, peak: 0xffffff,
      water: 0xf4f7ff, skyTop: 0xf7e6c4, skyBottom: 0xfff6e8, fog: 0xfbefdb, pineH: 0.33, pineL: 0.3, roundH: 0.3, roundL: 0.42,
      autumn: 0, bushH: 0.3, trunk: 0x9a6235, tiles: true, shedColors: [0xd9573f, 0x4a90d9, 0xf2c14e, 0x6abf69],
      minimapGrass: [240, 232, 214], minimapTree: 'rgba(130,80,40,0.8)', glow: 0xcfe0ff },
  },
  beach: {
    name: 'Sunny Beach', emoji: '🏖️', desc: 'Sand, palm trees and a big ocean to refill in. Climb the palms!',
    theme: 'beach', treeKind: 'palm', rockKind: 'castle', bushKind: 'grass', climb: 'palm tree',
    seed: 8080, half: 120, treeDensity: 0.45, pineRatio: 0, rocks: 60, bushes: 170, hills: 5, boxes: 12,
    ocean: { x: 66, amp: 7 },
    rivers: [{ name: 'Lagoon Creek', w: 3.4, pts: [[-130, -70], [-90, -55], [-50, -70], [-10, -40], [30, -55], [80, -45]] }],
    ponds: [{ name: 'Tide Pool', x: -55, z: 55, r: 9 }],
    pois: [
      { name: 'Surf Shack', x: 30, z: 20, r: 13 }, { name: 'Crab Cove', x: 35, z: -95, r: 12 },
      { name: 'Coconut Corner', x: -85, z: -15, r: 13 }, { name: 'Lifeguard Tower', x: 40, z: 80, r: 12 },
      { name: 'Shell Market', x: -30, z: 5, r: 14 }, { name: 'Sandcastle Kingdom', x: -80, z: 90, r: 13 },
      { name: 'Tide Pool', x: -40, z: 70, r: 8, noHut: true },
    ],
    pal: { grassA: 0xf5df9e, grassB: 0xebcf88, poi: 0xf8e6b5, sand: 0xd8bd7c, mud: 0xc7a76a, rock: 0xe9c97e, peak: 0xffffff,
      water: 0x2fc4e0, skyTop: 0x2f9bff, skyBottom: 0xd9f6ff, fog: 0xc9efff, pineH: 0.3, pineL: 0.35, roundH: 0.27, roundL: 0.4,
      autumn: 0, bushH: 0.2, trunk: 0xa0743f, shedColors: [0xff6b6b, 0x4ecdc4, 0xffd93d, 0xff9f1c],
      minimapGrass: [240, 216, 150], minimapTree: 'rgba(40,140,60,0.7)' },
  },
  roofs: {
    name: 'Rooftops', emoji: '🏙️', desc: 'Jump between city rooftops. Pools, chimneys and a gutter canal.',
    theme: 'roof', treeKind: 'round', rockKind: 'chimney', bushKind: 'planter', climb: 'tree',
    seed: 6262, half: 120, treeDensity: 0.12, pineRatio: 0, rocks: 95, bushes: 90, hills: 0, boxes: 18,
    blocks: { cell: 24, steps: 3, stepH: 0.65 }, // max step 1.3 m: a cat jump
    rivers: [{ name: 'Gutter Canal', w: 3, pts: [[-130, 10], [-70, 12], [-20, 5], [20, 14], [70, 6], [130, 12]] }],
    ponds: [{ name: 'Rooftop Pool', x: 50, z: -55, r: 8 }, { name: 'Penthouse Pool', x: -60, z: 60, r: 7 }],
    pois: [
      { name: 'Pigeon Plaza', x: -60, z: -60, r: 13 }, { name: 'Antenna Alley', x: 80, z: 70, r: 13 },
      { name: 'Skylight Square', x: 0, z: -40, r: 13 }, { name: 'Water Tower', x: 85, z: -90, r: 12 },
      { name: 'Chimney Corner', x: -90, z: 25, r: 13 }, { name: 'Neon Nook', x: 20, z: 60, r: 13 },
      { name: 'Penthouse Pool', x: -45, z: 75, r: 8, noHut: true },
    ],
    pal: { grassA: 0x9aa3ad, grassB: 0x8a939d, poi: 0xb8a990, sand: 0x7c858e, mud: 0x5d6670, rock: 0xb5523b, peak: 0xffffff,
      water: 0x36b8f0, skyTop: 0x5aa7ff, skyBottom: 0xffe1c4, fog: 0xf3dccb, pineH: 0.33, pineL: 0.3, roundH: 0.28, roundL: 0.42,
      autumn: 0, bushH: 0.3, trunk: 0x6b4a33, shedColors: [0x4a4f5a, 0x2e86de, 0xe55039, 0x78e08f],
      minimapGrass: [150, 158, 168], minimapTree: 'rgba(40,110,50,0.8)' },
  },
  haunted: {
    name: 'Haunted House', emoji: '🎃', desc: 'Always night! Dead trees, graves, glowing pumpkins and a spooky mansion.',
    theme: 'haunted', treeKind: 'dead', rockKind: 'grave', bushKind: 'pumpkin', climb: 'dead tree', weathers: ['night'],
    seed: 1313, half: 120, treeDensity: 0.85, pineRatio: 0, rocks: 120, bushes: 170, hills: 9, boxes: 12,
    rivers: [{ name: 'Slime Swamp', w: 4.5, pts: [[40, -130], [25, -80], [50, -40], [20, 0], [45, 45], [15, 90], [35, 130]] }],
    ponds: [{ name: 'Witch Pond', x: -60, z: -40, r: 11 }],
    pois: [
      { name: 'Spooky Mansion', x: -45, z: 30, r: 18, mansion: true }, { name: 'Graveyard', x: 80, z: -60, r: 15 },
      { name: 'Witch Hut', x: -85, z: -80, r: 12 }, { name: 'Bat Cave', x: 85, z: 75, r: 12 },
      { name: 'Pumpkin Patch', x: -20, z: -85, r: 14 }, { name: 'Ghost Gate', x: -85, z: 85, r: 12 },
      { name: 'Witch Pond', x: -42, z: -58, r: 8, noHut: true },
    ],
    pal: { grassA: 0x55633f, grassB: 0x434f33, poi: 0x5f5240, sand: 0x6b5a45, mud: 0x2f3a24, rock: 0x8a8f99, peak: 0xffffff,
      water: 0x5fd94a, skyTop: 0x2a1a4a, skyBottom: 0x6a4a7a, fog: 0x3a2a4a, pineH: 0.33, pineL: 0.3, roundH: 0.08, roundL: 0.3,
      autumn: 0, bushH: 0.08, trunk: 0x3d302a, shedColors: [0x3b2a4a, 0x4a3b2a, 0x2a3b4a, 0x5a2a2a],
      minimapGrass: [80, 95, 62], minimapTree: 'rgba(30,20,20,0.8)', glow: 0x3cff5a },
  },
};
export const MAP_IDS = Object.keys(MAPS);

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function distSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return Math.sqrt(qx * qx + qz * qz);
}

const cache = new Map();
// Returns the (cached) world object for a map id.
export function getWorld(id) {
  if (!MAPS[id]) id = 'forest';
  if (!cache.has(id)) cache.set(id, buildWorld(id));
  return cache.get(id);
}

function buildWorld(id) {
  const def = MAPS[id];
  const HALF = def.half;
  const PLAY_HALF = HALF - 7;
  const SEED = def.seed;
  const PONDS = def.ponds;
  const POIS = def.pois;

  const RIVERS = def.rivers.map((r) => {
    const pts = r.pts, out = [];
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

  const OCEAN = def.ocean || null;
  const shoreX = (z) => OCEAN.x + Math.sin(z * 0.045) * OCEAN.amp + Math.sin(z * 0.11 + 1) * 2;
  const RIVER_POINTS = [];
  if (OCEAN) for (let z = -PLAY_HALF + 10; z < PLAY_HALF - 10; z += 12) RIVER_POINTS.push([Math.min(PLAY_HALF - 6, shoreX(z) + 4), z]);
  for (const r of RIVERS) for (let i = 0; i < r.path.length; i += 3) {
    const [x, z] = r.path[i];
    if (Math.abs(x) < PLAY_HALF - 4 && Math.abs(z) < PLAY_HALF - 4) RIVER_POINTS.push([x, z]);
  }
  for (const p of PONDS) RIVER_POINTS.push([p.x, p.z]);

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
    if (OCEAN) { const d = shoreX(z) - x; if (d < best) best = d; } // the sea fills everything east of the shore
    return best;
  }

  const BL = def.blocks;
  // Rooftops: every building is a flat square block; neighbours differ by a jumpable step.
  const blockStep = (x, z) => Math.floor(hash2(Math.floor(x / BL.cell), Math.floor(z / BL.cell), SEED) * BL.steps);
  const blockShade = (x, z) => (BL ? hash2(Math.floor(x / BL.cell) + 9, Math.floor(z / BL.cell) - 9, SEED) : 0);
  // distance to the nearest roof edge (for the light rim drawn along each roof)
  const blockEdge = (x, z) => { if (!BL) return 99; const c = BL.cell, fx = ((x % c) + c) % c, fz = ((z % c) + c) % c; return Math.min(fx, c - fx, fz, c - fz); };
  const baseH = BL ? (x, z) => 1.2 + blockStep(x, z) * BL.stepH
    : (x, z) => 1.2 + Math.pow(fbm(x * 0.018 + 50, z * 0.018 + 50, SEED), 1.6) * def.hills;
  function heightRaw(x, z, wd) {
    let h = baseH(x, z);
    for (const p of POIS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r + 8) h += (baseH(p.x, p.z) - h) * smoothstep(p.r + 8, p.r * 0.5, d);
    }
    const e = Math.max(Math.abs(x), Math.abs(z));
    if (e > HALF - 22) h += Math.pow(e - (HALF - 22), 2) * 0.08; // hills around the edge
    if (wd < 0) h = Math.max(-1.7, -0.45 + wd * 0.3);
    else h = -0.45 + (h + 0.45) * smoothstep(0, 8, wd);
    return h;
  }

  const GRID = 2 * HALF + 1;
  const heights = new Float32Array(GRID * GRID);
  const waterDist = new Float32Array(GRID * GRID);
  for (let iz = 0; iz < GRID; iz++) {
    for (let ix = 0; ix < GRID; ix++) {
      const x = ix - HALF, z = iz - HALF;
      const wd = waterDistRaw(x, z);
      waterDist[iz * GRID + ix] = wd;
      heights[iz * GRID + ix] = heightRaw(x, z, wd);
    }
  }
  function sampleGrid(arr, x, z) {
    const fx = Math.max(0, Math.min(GRID - 1.001, x + HALF));
    const fz = Math.max(0, Math.min(GRID - 1.001, z + HALF));
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const i = iz * GRID + ix;
    const a = arr[i], b = arr[i + 1], c = arr[i + GRID], d = arr[i + GRID + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }
  const heightAt = (x, z) => sampleGrid(heights, x, z);
  const waterDistAt = (x, z) => sampleGrid(waterDist, x, z);
  const groundY = (x, z) => Math.max(heightAt(x, z), FLOAT_Y);
  const inWater = (x, z) => heightAt(x, z) < -0.2;

  // ---------- obstacles: vertical cylinders { x, z, r, y0, h, kind } ----------
  const TREES = [], ROCKS = [], BUSHES = [], SHEDS = [], CRATES = [], OBSTACLES = [];
  const CELL = 10;
  const grid = new Map();
  function addObstacle(o) {
    OBSTACLES.push(o);
    for (let cx = Math.floor((o.x - o.r) / CELL); cx <= Math.floor((o.x + o.r) / CELL); cx++) {
      for (let cz = Math.floor((o.z - o.r) / CELL); cz <= Math.floor((o.z + o.r) / CELL); cz++) {
        const k = cx * 1000 + cz;
        let a = grid.get(k);
        if (!a) grid.set(k, (a = []));
        a.push(o);
      }
    }
  }
  const nearPoi = (x, z, pad) => POIS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + pad);

  const rnd = mulberry32(SEED * 3 + 1);
  for (const p of POIS) {
    if (p.noHut) continue;
    if (p.mansion) { // one big spooky house instead of two huts
      const x = p.x, z = p.z, w = 15, l = 11, rot = 0.3, y = heightRaw(x, z, waterDistRaw(x, z));
      SHEDS.push({ x, z, w, l, rot, y, color: 0, big: true });
      const c = Math.cos(rot), s = Math.sin(rot);
      for (const [px, pz] of [[-w / 2, -l / 2], [w / 2, -l / 2], [-w / 2, l / 2], [w / 2, l / 2], [0, l / 2], [0, -l / 2]]) {
        addObstacle({ x: x + px * c - pz * s, z: z + px * s + pz * c, r: 0.4, y0: y - 1, h: 7, kind: 'post' });
      }
      continue;
    }
    for (let i = 0; i < 2; i++) {
      const a = rnd() * Math.PI * 2;
      const x = p.x + Math.cos(a + i * Math.PI) * p.r * 0.45, z = p.z + Math.sin(a + i * Math.PI) * p.r * 0.45;
      if (waterDistRaw(x, z) < 4) continue;
      const w = 6, l = 5, rot = rnd() * Math.PI;
      const y = heightRaw(x, z, waterDistRaw(x, z));
      SHEDS.push({ x, z, w, l, rot, y, color: Math.floor(rnd() * 4) });
      const c = Math.cos(rot), s = Math.sin(rot);
      for (const [px, pz] of [[-w / 2, -l / 2], [w / 2, -l / 2], [-w / 2, l / 2], [w / 2, l / 2]]) {
        addObstacle({ x: x + px * c - pz * s, z: z + px * s + pz * c, r: 0.25, y0: y - 1, h: 4, kind: 'post' });
      }
      for (let k = 0; k < 2; k++) {
        const ca = rnd() * Math.PI * 2;
        const cx = x + Math.cos(ca) * 5.5, cz = z + Math.sin(ca) * 5.5;
        if (waterDistRaw(cx, cz) < 2) continue;
        const crate = { x: cx, z: cz, r: 0.75, y0: heightRaw(cx, cz, waterDistRaw(cx, cz)) - 0.5, h: 1.8, kind: 'crate', rot: rnd() * Math.PI, s: 1.1 };
        CRATES.push(crate); addObstacle(crate);
      }
    }
  }
  const step = 6.5;
  for (let gx = -HALF; gx < HALF; gx += step) {
    for (let gz = -HALF; gz < HALF; gz += step) {
      const x = gx + rnd() * step, z = gz + rnd() * step;
      const density = fbm(x * 0.03, z * 0.03, SEED + 99);
      if (rnd() > density * def.treeDensity) continue;
      const wd = waterDistRaw(x, z);
      if (wd < 3.5 || nearPoi(x, z, -2) || Math.max(Math.abs(x), Math.abs(z)) > HALF - 3) continue;
      const scale = 0.8 + rnd() * 0.7;
      const type = def.treeKind || (rnd() < def.pineRatio ? 'pine' : 'round');
      const t = { x, z, r: 0.45 * scale, y0: heightRaw(x, z, wd) - 1, h: 9 * scale, kind: 'tree', type, scale, rot: rnd() * 6.28, hue: rnd() };
      TREES.push(t); addObstacle(t);
    }
  }
  for (let i = 0; i < def.rocks; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 8), z = (rnd() * 2 - 1) * (HALF - 8);
    const wd = waterDistRaw(x, z);
    if (wd < -1 || nearPoi(x, z, -4)) continue;
    const s = 0.6 + rnd() * 1.6;
    const r = { x, z, r: s * 0.95, y0: heightRaw(x, z, wd) - 1, h: s * 1.6, kind: 'rock', s, rot: rnd() * 6.28 };
    ROCKS.push(r); addObstacle(r);
  }
  for (let i = 0; i < def.bushes; i++) {
    const x = (rnd() * 2 - 1) * (HALF - 6), z = (rnd() * 2 - 1) * (HALF - 6);
    const wd = waterDistRaw(x, z);
    if (wd < 1.5) continue;
    BUSHES.push({ x, z, y: heightRaw(x, z, wd), s: 0.7 + rnd() * 0.9, hue: rnd() });
  }

  function obstaclesNear(x, z, rad = 2) {
    const out = [];
    for (let cx = Math.floor((x - rad) / CELL); cx <= Math.floor((x + rad) / CELL); cx++) {
      for (let cz = Math.floor((z - rad) / CELL); cz <= Math.floor((z + rad) / CELL); cz++) {
        const a = grid.get(cx * 1000 + cz);
        if (a) for (const o of a) if (!out.includes(o)) out.push(o);
      }
    }
    return out;
  }

  // Push a position out of obstacles and keep it inside the map. Mutates pos {x,y,z}.
  function resolveCollision(pos, radius) {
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

  function pointBlocked(x, y, z) {
    if (y < heightAt(x, z) - 0.05) return 'ground';
    for (const o of obstaclesNear(x, z, 1)) {
      if (y < o.y0 || y > o.y0 + o.h) continue;
      let r = o.r;
      if (o.kind === 'tree' && y > o.y0 + o.h * 0.35) r = o.r * 3.2 * (1 - (y - o.y0 - o.h * 0.35) / (o.h * 0.75));
      if (r > 0 && (x - o.x) ** 2 + (z - o.z) ** 2 < r * r) return o.kind;
    }
    return null;
  }

  function lineOfSight(ax, ay, az, bx, by, bz) {
    const d = Math.hypot(bx - ax, by - ay, bz - az);
    const n = Math.ceil(d / 1.2);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (pointBlocked(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  // ---------- hiding spots ----------
  // Bushes you can hide in (fast lookup by grid cell).
  const bushGrid = new Map();
  for (const b of BUSHES) {
    const k = Math.floor(b.x / CELL) * 1000 + Math.floor(b.z / CELL);
    let a = bushGrid.get(k); if (!a) bushGrid.set(k, (a = [])); a.push(b);
  }
  function bushAt(x, z) {
    for (let cx = Math.floor((x - 3) / CELL); cx <= Math.floor((x + 3) / CELL); cx++) {
      for (let cz = Math.floor((z - 3) / CELL); cz <= Math.floor((z + 3) / CELL); cz++) {
        const a = bushGrid.get(cx * 1000 + cz);
        if (a) for (const b of a) if (Math.hypot(x - b.x, z - b.z) < b.s * 1.25) return b;
      }
    }
    return null;
  }
  // The nearest tree trunk within reach (for climbing).
  function treeAt(x, z, reach = 1.6) {
    let best = null, bd = 1e9;
    for (const o of obstaclesNear(x, z, reach + 1)) {
      if (o.kind !== 'tree') continue;
      const d = Math.hypot(x - o.x, z - o.z) - o.r;
      if (d < reach && d < bd) { bd = d; best = o; }
    }
    return best;
  }
  // Cardboard boxes: start spots (the match moves them when cats carry them around).
  const BOXES = [];
  const brnd = mulberry32(SEED * 7 + 3);
  for (let tries = 0; BOXES.length < (def.boxes ?? 14) && tries < 2000; tries++) {
    const x = (brnd() * 2 - 1) * (PLAY_HALF - 10), z = (brnd() * 2 - 1) * (PLAY_HALF - 10);
    if (waterDistAt(x, z) < 2.5) continue;
    if (obstaclesNear(x, z, 2).some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 1.6)) continue;
    if (BOXES.some((b) => Math.hypot(b.x - x, b.z - z) < 18)) continue;
    BOXES.push({ x, z, rot: brnd() * Math.PI });
  }

  function poiNameAt(x, z) {
    let best = null, bd = 1e9;
    for (const p of POIS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < bd) { bd = d; best = p; }
    }
    return bd < 30 ? best.name : def.name;
  }

  return {
    id, def, name: def.name, pal: def.pal, MAP_HALF: HALF, PLAY_HALF, WATER_LEVEL, FLOAT_Y,
    RIVERS, PONDS, POIS, RIVER_POINTS, TREES, ROCKS, BUSHES, SHEDS, CRATES, OBSTACLES, BOXES,
    heightAt, waterDistAt, groundY, inWater, obstaclesNear, resolveCollision, pointBlocked, lineOfSight, poiNameAt,
    bushAt, treeAt, blockShade, blockEdge, theme: def.theme || 'wild', climbName: def.climb || 'tree',
    mulberry32,
  };
}
