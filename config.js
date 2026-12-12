// Shared game configuration (used by both server and browser).

export const MAX_PLAYERS = 10;

export const PLAYER = {
  baseSpeed: 7,
  sprintMul: 1.45,
  waterSpeedMul: 0.7,
  jumpVel: 7.5,
  gravity: 22,
  radius: 0.45,
  eyeHeight: 1.25,
  maxReserve: 120,
  startReserve: 30,
  slots: 2,
};

// Shown in the menu and in /api/version, so you can see which version a server runs.
export const GAME_VERSION = '2.9.0';

// Respawn mode: every cat has a few lives. Most soaks at the end = Cat King.
export const LIVES = 5;
// Seconds before you come back: 3 s after your first soak, rising evenly to 5 s for your last respawn.
export const RESPAWN_MIN = 3;
export const RESPAWN_MAX = 5;
export function respawnDelay(deaths, lives = LIVES) {
  const steps = Math.max(1, lives - 2); // respawns available = lives - 1
  const t = Math.min(1, Math.max(0, (deaths - 1) / steps));
  return Math.round((RESPAWN_MIN + (RESPAWN_MAX - RESPAWN_MIN) * t) * 10) / 10;
}
export const SPAWN_SHIELD = 3;    // seconds of no damage after respawning (ends early if you shoot)
export const MATCH_TIME = 420;    // the match ends after 7 minutes (or when one cat has lives left)

// Five playable cat breeds.
export const BREEDS = {
  tabby: {
    meow: { p: 1.0, len: 1.0, wob: 0.3 },
    name: 'Tabby', hp: 100, speed: 1.0, scale: 1.0, reserveMul: 1, reloadMul: 1, healMul: 1,
    desc: 'Balanced all-rounder. Good at everything.',
    perk: 'No weaknesses',
    colors: { body: 0xe8a04a, dark: 0x9a5a22, belly: 0xfff1d6, eye: 0x6fcf3f, nose: 0xff8fa3 },
  },
  siamese: {
    meow: { p: 1.15, len: 1.35, wob: 0.6, nasal: 0.9 },
    name: 'Siamese', hp: 85, speed: 1.14, scale: 0.95, reserveMul: 1, reloadMul: 1, healMul: 1,
    desc: 'Sleek and speedy. Hard to hit, easy to soak.',
    perk: '+14% move speed',
    colors: { body: 0xf3e6cc, dark: 0x5a3b2a, belly: 0xfffaf0, eye: 0x4fb3ff, nose: 0x6b4a3a },
  },
  persian: {
    meow: { p: 0.92, len: 1.2, wob: 0.15 },
    name: 'Persian', hp: 125, speed: 0.9, scale: 1.05, reserveMul: 1, reloadMul: 1, healMul: 1,
    desc: 'So fluffy it takes ages to get soaked.',
    perk: '+25% dry meter',
    colors: { body: 0xf5f5f7, dark: 0xb9b9c6, belly: 0xffffff, eye: 0xf0a020, nose: 0xffa0b4 },
  },
  mainecoon: {
    meow: { p: 0.68, len: 1.4, wob: 0.25, growl: 0.35 },
    name: 'Maine Coon', hp: 110, speed: 0.96, scale: 1.15, reserveMul: 1.5, reloadMul: 1, healMul: 1,
    desc: 'Big, bushy, and carries extra water.',
    perk: '+50% water reserve',
    colors: { body: 0x7a5236, dark: 0x3e2716, belly: 0xe9d6bd, eye: 0xd9c13a, nose: 0x3a2418 },
  },
  sphynx: {
    meow: { p: 1.45, len: 0.7, wob: 0.5, nasal: 0.4 },
    name: 'Sphynx', hp: 90, speed: 1.06, scale: 0.95, reserveMul: 1, reloadMul: 0.6, healMul: 1.3,
    desc: 'No fur to dry, so it reloads and heals fast.',
    perk: 'Fast reload, +30% healing',
    colors: { body: 0xf2bfa8, dark: 0xd99883, belly: 0xf8d3c3, eye: 0x7de0b0, nose: 0xe87d8c },
  },
  bengal: {
    meow: { p: 0.85, len: 0.8, wob: 0.1, growl: 0.2 },
    name: 'Bengal', hp: 95, speed: 1.1, scale: 1.0, reserveMul: 1, reloadMul: 0.85, healMul: 1,
    desc: 'A spotty little leopard. Quick feet, quick paws.',
    perk: '+10% speed, 15% faster reload',
    colors: { body: 0xe9a93c, dark: 0x5a3414, belly: 0xfbe6b8, eye: 0x9ad13a, nose: 0xc76a5a },
  },
  ragdoll: {
    meow: { p: 1.05, len: 1.5, wob: 0.2 },
    name: 'Ragdoll', hp: 115, speed: 0.94, scale: 1.08, reserveMul: 1, reloadMul: 1, healMul: 1.4,
    desc: 'Big, floppy and relaxed. Treats work wonders on it.',
    perk: '+15% dry meter, +40% healing',
    colors: { body: 0xf7f1e6, dark: 0x8a7a92, belly: 0xffffff, eye: 0x3f8cff, nose: 0xf2a0b0 },
  },
  blackcat: {
    meow: { p: 0.78, len: 1.1, wob: 0.35, growl: 0.7 },
    name: 'Black Cat', hp: 88, speed: 1.08, scale: 0.88, reserveMul: 1, reloadMul: 1, healMul: 1,
    desc: 'A shadow in the trees. The smallest cat is the hardest to hit.',
    perk: 'Smallest target, +8% speed',
    colors: { body: 0x2a2730, dark: 0x111016, belly: 0x3d3946, eye: 0xffd23f, nose: 0x5a4a55 },
  },
};
export const BREED_IDS = Object.keys(BREEDS);

// Water guns. tank = shots per fill, cost = water per shot when reloading.
export const WEAPONS = {
  pistol: {
    name: 'Squirt Pistol', rarity: 'common', dmg: 10, interval: 0.26, tank: 14, cost: 1,
    speed: 48, grav: 14, spread: 0.012, pellets: 1, reload: 1.0, auto: false, life: 1.6, size: 0.12,
    color: 0xff6fae, accent: 0xffe14d,
  },
  rifle: {
    name: 'Splash Rifle', rarity: 'rare', dmg: 8, interval: 0.11, tank: 32, cost: 1,
    speed: 56, grav: 12, spread: 0.022, pellets: 1, reload: 1.8, auto: true, life: 1.7, size: 0.12,
    color: 0x34c3ff, accent: 0xff9f1c,
  },
  shotgun: {
    name: 'Super Soaker', rarity: 'rare', dmg: 9, interval: 0.85, tank: 6, cost: 3,
    speed: 42, grav: 16, spread: 0.085, pellets: 7, reload: 2.0, auto: false, life: 0.9, size: 0.14,
    color: 0x7ee04f, accent: 0x7d3cff,
  },
  sniper: {
    name: 'Hydro Sniper', rarity: 'epic', dmg: 60, interval: 1.2, tank: 4, cost: 5,
    speed: 130, grav: 4, spread: 0.002, pellets: 1, reload: 2.4, auto: false, life: 2.2, size: 0.16,
    color: 0xa86bff, accent: 0x2ee6c8, scope: true,
  },
  balloon: {
    name: 'Balloon Lobber', rarity: 'legendary', dmg: 50, interval: 1.0, tank: 3, cost: 8,
    speed: 28, grav: 20, spread: 0.01, pellets: 1, reload: 2.2, auto: false, life: 3.0, size: 0.35,
    splash: 4.5, color: 0xffb020, accent: 0xff3d6e,
  },
};
export const WEAPON_IDS = Object.keys(WEAPONS);

export const RARITY_COLORS = {
  common: '#cfd8dc', rare: '#3aa0ff', epic: '#b065ff', legendary: '#ffb020',
};

// Healing treats + water bottles.
export const ITEMS = {
  bottle: { name: 'Water Bottle', water: 40 },
  fish: { name: 'Fish Treat', heal: 20, time: 1.0, max: 6, key: '3' },
  tuna: { name: 'Tuna Can', heal: 50, time: 2.5, max: 3, key: '4' },
  catnip: { name: 'Catnip Cookie', heal: 30, time: 1.5, max: 2, boost: 8, boostMul: 1.25, key: '5' },
};
export const TREAT_IDS = ['fish', 'tuna', 'catnip'];

// The shrinking safe zone ("Bath Storm"), sized to the map.
// Slow on purpose: about 7.5 minutes from the first wait to the final circle.
export function zonePlan(half) {
  return {
    start: half * 1.45,
    phases: [
      { wait: 75, shrink: 50, r: half * 0.62, dps: 1 },
      { wait: 60, shrink: 45, r: half * 0.38, dps: 2 },
      { wait: 50, shrink: 40, r: half * 0.2, dps: 3 },
      { wait: 40, shrink: 30, r: half * 0.08, dps: 5 },
      { wait: 30, shrink: 30, r: 0, dps: 8 },
    ],
  };
}

export const BOT_NAMES = [
  'Mittens', 'Whiskers', 'Biscuit', 'Pumpkin', 'Noodle', 'Mochi', 'Pickles', 'Socks',
  'Ziggy', 'Pepper', 'Muffin', 'Clover', 'Tofu', 'Sprinkles', 'Nugget', 'Waffles',
  'Bean', 'Luna', 'Gizmo', 'Marbles',
];

export const BOT_DIFFICULTY = {
  easy: { aimError: 0.09, reaction: 0.85, sight: 45, fireMul: 1.6 },
  normal: { aimError: 0.05, reaction: 0.5, sight: 60, fireMul: 1.25 },
  hard: { aimError: 0.025, reaction: 0.28, sight: 75, fireMul: 1.0 },
};

// ---------- Weather (the lobby host picks one, or Random) ----------
export const WEATHER = {
  clear: { name: 'Sunny', emoji: '☀️', desc: 'Clear skies.' },
  rain: { name: 'Rain', emoji: '🌧️', desc: 'Rain slowly refills every water gun.' },
  fog: { name: 'Fog', emoji: '🌫️', desc: "Thick fog: you can't see far." },
  night: { name: 'Night', emoji: '🌙', desc: 'Dark, with glowing water and fireflies.' },
};
export const WEATHER_IDS = Object.keys(WEATHER);
export const RAIN_REFILL_EVERY = 2; // seconds per +1 water in the gun you hold

// ---------- Hiding spots ----------
export const HIDE = {
  revealTime: 2,      // shooting or getting hit shows you for this long
  seeDist: 6,         // hidden cats are still seen from this close
  bushQuiet: 1.5,     // seconds without shooting before a bush hides you
  perchHeight: 3.6,   // how high you sit in a tree (times the tree's size)
  boxSpeed: 0.6,      // move speed inside a cardboard box
  boxReach: 2.0,      // how close you must be to climb into a box
  treeReach: 1.6,     // how close to a trunk you must be to climb it
};

// ---------- Cat traps ----------
export const TRAPS = {
  yarn: { name: 'Yarn ball', emoji: '🧶', count: 10, slowMul: 0.5, time: 3 },
  hair: { name: 'Hairball', emoji: '🤢', count: 8, slipSpeed: 6, time: 0.8 },
};
export const TRAP_RESPAWN = 25; // seconds until a used trap appears somewhere else
export const TRAP_RADIUS = 0.9;

// ---------- Game modes (v2.8) ----------
export const MODES = {
  respawn: { name: 'Cat King', emoji: '👑', desc: '5 lives each. Most soaks wins the crown.', lives: 5 },
  lastcat: { name: 'Last Cat Standing', emoji: '🐾', desc: 'Only ONE life! The last dry cat wins.', lives: 1 },
  sniper: { name: 'Sniper Only', emoji: '🎯', desc: 'Everyone gets Hydro Snipers. No other guns!', lives: 5 },
  koth: { name: 'King of the Hill', emoji: '⛰️', desc: 'Hold the moving hill alone to score. First to 45 points wins!', lives: 99 },
};
export const MODE_IDS = Object.keys(MODES);
export const KOTH = { radius: 9, moveEvery: 45, target: 45 };

// ---------- Far-away fight markers (v2.9) ----------
// Shots closer than `near` metres are not marked (you can see those cats).
export const FIGHT = { near: 30, life: 3, skull: 6, maxArcs: 4 };
