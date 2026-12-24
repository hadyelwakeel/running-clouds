import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mulberry32 } from './utils.js';

export const length = 486;
export const path = () => 0;
export const sections = ['Bab Zuweila', 'Souq Al-Muizz', 'Al-Muizz Street', 'Al-Hakim Mosque'];
export const section = (d) => sections[Math.min(3, Math.max(0, Math.floor((d / length) * 4)))];

/** Ground band used by the shared movement code. */
export const platforms = [{ start: -1, end: length + 1, x: 0, halfWidth: 3.5, height: 0 }];

// ————————————————————————————— Layout —————————————————————————————
const SHIFT = 2.4;
const FLOOR_SCALE_X = 1.75;
const JUNCTION_FIRST_Z = -32;
const JUNCTION_STEP = 50;
const JUNCTION_COUNT = 9;

const MAIN_HW = 3.5;
const MAIN_MIN_Z = -482.2;
const MAIN_MAX_Z = 16.2;
const COURT_HX = 13.25;
const COURT_MIN_Z = -486.55;
const COURT_MAX_Z = -482.0;
const MOUTH_HZ = 2.15;
const MOUTH_MAX_X = 8.2;
const ALLEY_HZ = 1.25;
const OUTER_X = 22.55;

const CAM_MAIN_HW = 3.62;
const CAM_MAIN_MIN_Z = -482.3;
const CAM_MAIN_MAX_Z = 16.45;
const CAM_COURT_HX = 13.35;
const CAM_COURT_MIN_Z = -486.72;
const CAM_COURT_MAX_Z = -482.0;
const CAM_MOUTH_HZ = 2.28;
const CAM_MOUTH_MAX_X = 8.25;
const CAM_ALLEY_HZ = 1.38;
const CAM_OUTER_X = 22.68;

const junctionZ = (j) => JUNCTION_FIRST_Z - JUNCTION_STEP * j;

function junctionIndexForZ(z) {
  const j = Math.round((JUNCTION_FIRST_Z - z) / JUNCTION_STEP);
  return j >= 0 && j < JUNCTION_COUNT ? j : -1;
}

function walkableAt(x, z) {
  if (Math.abs(x) <= MAIN_HW && z >= MAIN_MIN_Z && z <= MAIN_MAX_Z) return true;
  if (Math.abs(x) <= COURT_HX && z >= COURT_MIN_Z && z <= COURT_MAX_Z) return true;
  const j = junctionIndexForZ(z);
  if (j >= 0) {
    const dz = Math.abs(z - junctionZ(j));
    const ax = Math.abs(x);
    if (dz <= MOUTH_HZ && ax <= MOUTH_MAX_X) return true;
    if (dz <= ALLEY_HZ && ax <= OUTER_X) return true;
  }
  return false;
}

function cameraAllowedAt(x, z) {
  if (Math.abs(x) <= CAM_MAIN_HW && z >= CAM_MAIN_MIN_Z && z <= CAM_MAIN_MAX_Z) return true;
  if (Math.abs(x) <= CAM_COURT_HX && z >= CAM_COURT_MIN_Z && z <= CAM_COURT_MAX_Z) return true;
  const j = junctionIndexForZ(z);
  if (j >= 0) {
    const dz = Math.abs(z - junctionZ(j));
    const ax = Math.abs(x);
    if (dz <= CAM_MOUTH_HZ && ax <= CAM_MOUTH_MAX_X) return true;
    if (dz <= CAM_ALLEY_HZ && ax <= CAM_OUTER_X) return true;
  }
  return false;
}

/** Camera yaw that looks straight down the current street/alley. */
export function corridorYaw(x, z) {
  // As soon as the runner steps off the main street into a side opening,
  // swing the camera behind them and look down the alley.
  if (Math.abs(x) <= MAIN_HW + 0.35) return 0;
  const j = junctionIndexForZ(z);
  if (j < 0) return 0;
  const dz = Math.abs(z - junctionZ(j));
  if (dz <= MOUTH_HZ + 0.8) return x < 0 ? Math.PI / 2 : -Math.PI / 2;
  return 0;
}

// ————————————————————————————— Side lanes —————————————————————————————
const KIND_TABLE = [
  ['shortcut', 'reward'],
  ['reward', 'scenic'],
  ['scenic', 'shortcut'],
  ['scenic', 'reward'],
  ['shortcut', 'scenic'],
  ['reward', 'scenic'],
  ['scenic', 'shortcut'],
  ['reward', 'scenic'],
  ['scenic', 'reward'],
];
const SHORTCUT_TARGETS = { '0w': -178.2, '2e': -278.2, '4w': -378.2, '6e': -458.0 };
const SCENIC_NAMES = [
  'Henna Courtyard',
  'Lantern Row',
  'Spice Nook',
  'Copper Smith',
  'Kilim Gallery',
  'Nightingale Arch',
  'Saffron Corner',
  'Bookbinder Alley',
];
const REWARD_NAMES = [
  'Spice merchant chest',
  'Lantern maker chest',
  'Coppersmith chest',
  'Kilim weaver chest',
  'Bookbinder chest',
  'Sultan chest',
];

export const sideLanes = [];
let scenicIdx = 0;
let rewardIdx = 0;
for (let j = 0; j < JUNCTION_COUNT; j++) {
  for (const [side, dir] of [['w', -1], ['e', 1]]) {
    const z = junctionZ(j);
    const kind = KIND_TABLE[j][dir < 0 ? 0 : 1];
    const id = `${j}${side}`;
    const lane = {
      id,
      junction: j,
      side,
      dir,
      kind,
      z,
      outerX: dir * OUTER_X,
      portalX: dir * 20.7,
      endX: dir * 20.85,
      coinIds: [],
    };
    if (kind === 'shortcut') {
      lane.targetZ = SHORTCUT_TARGETS[id];
      lane.skipMeters = Math.round(z - lane.targetZ);
      lane.label = 'Shortcut';
      lane.signTitle = 'SHORTCUT';
      lane.signSub = `${lane.skipMeters} m ahead`;
    } else if (kind === 'reward') {
      lane.label = REWARD_NAMES[rewardIdx++] || 'Treasure chest';
      lane.signTitle = 'TREASURE LANE';
      lane.signSub = 'Collect every coin';
    } else {
      lane.name = SCENIC_NAMES[scenicIdx++] || 'Old Cairo corner';
      lane.label = lane.name;
      lane.signTitle = lane.name.toUpperCase();
      lane.signSub = 'SCENIC SIDE LANE';
    }
    sideLanes.push(lane);
  }
}
export const rewardLanes = sideLanes.filter((l) => l.kind === 'reward');

// ————————————————————————————— Obstacles —————————————————————————————
export const obstacles = [
  { id: 0, type: 'crates', label: 'Market crates', x: -1.9, z: -14, shape: 'box', hx: 0.8, hz: 0.72, top: 1.05, div: 150 },
  { id: 1, type: 'pots', label: 'Clay pots', x: 2.1, z: -62, shape: 'circle', r: 0.75, top: 0.78, div: 420 },
  { id: 2, type: 'cart', label: 'Vendor cart', x: -1.6, z: -108, shape: 'box', hx: 0.72, hz: 1.05, top: 1.0, div: 270 },
  { id: 3, type: 'barrier', label: 'Road barrier', x: 1.8, z: -155, shape: 'box', hx: 1.0, hz: 0.32, top: 0.88, div: 300 },
  { id: 4, type: 'barrels', label: 'Barrels', x: -1.2, z: -205, shape: 'circle', r: 0.8, top: 0.88, div: 390 },
  { id: 5, type: 'crates', label: 'Spice crates', x: 1.5, z: -254, shape: 'box', hx: 0.8, hz: 0.72, top: 1.05, div: 330 },
  { id: 6, type: 'pots', label: 'Clay pots', x: -1.8, z: -300, shape: 'circle', r: 0.75, top: 0.78, div: 450 },
  { id: 7, type: 'cart', label: 'Vendor cart', x: 1.4, z: -351, shape: 'box', hx: 0.72, hz: 1.05, top: 1.0, div: 210 },
  { id: 8, type: 'barrier', label: 'Road barrier', x: -1.5, z: -401, shape: 'box', hx: 1.0, hz: 0.32, top: 0.88, div: 240 },
  { id: 9, type: 'pots', label: 'Clay pots', x: 1.7, z: -452, shape: 'circle', r: 0.75, top: 0.78, div: 480 },
];

function obstacleContains(o, x, z, pad = 0) {
  if (o.shape === 'circle') {
    const dx = x - o.x;
    const dz = z - o.z;
    const r = o.r + pad;
    return dx * dx + dz * dz <= r * r;
  }
  return Math.abs(x - o.x) <= o.hx + pad && Math.abs(z - o.z) <= o.hz + pad;
}

// ————————————————————————————— NPCs —————————————————————————————
const VISITOR_LAYOUT = [
  { x: -3.45, z: 8.0 },
  { x: 3.45, z: 3.0 },
  { x: -3.45, z: -2.1 },
  { x: 3.45, z: -1.6 },
  { x: 3.45, z: -7.3 },
  { x: -3.45, z: -11.8 },
  { x: -3.45, z: -17.2 },
  { x: 3.45, z: -20.9 },
];

const ROBE_COLORS = [0x2f5d8a, 0x7a3b2e, 0x2e6b54, 0xc9a24b, 0x6b4a7a, 0x3b4f63, 0xd9c7a3, 0x8a4b2a, 0x274a5e, 0x9c3d3d];
const SKIN_COLORS = [0xd9a066, 0xc78a55, 0xe8b98a, 0xa96f43, 0xf0c9a0, 0x8d5a34];
const HAT_COLORS = [0xf1e6cf, 0xc0392b, 0x2e6b54, 0x3b4f63, 0xd9b04b, 0xf5efe2, 0x704214];

const npcRand = mulberry32(0x5eed1234);
const pick = (arr) => arr[Math.floor(npcRand() * arr.length)];
const proceduralNpcs = [];

function addNpc(kind, x, z, extra = {}) {
  proceduralNpcs.push({
    kind,
    baseX: x,
    baseZ: z,
    x,
    z,
    radius: kind === 'guide' ? 0.32 : 0.33,
    phase: npcRand() * Math.PI * 2,
    speed: extra.speed ?? 0.65,
    range: extra.range ?? 0,
    robe: pick(ROBE_COLORS),
    skin: pick(SKIN_COLORS),
    hat: pick(HAT_COLORS),
    scale: 0.92 + npcRand() * 0.12,
    face: x > 0 ? -Math.PI / 2 : Math.PI / 2,
    ...extra,
  });
}

// Shoppers standing at the shopfront edges.
const STANDING_SPOTS = [
  [3.42, -48],
  [-3.42, -98],
  [3.42, -146],
  [-3.42, -198],
  [3.42, -248],
  [-3.42, -318],
  [3.42, -368],
  [-3.42, -418],
];
for (const [x, z] of STANDING_SPOTS) addNpc('stand', x, z);

// Walkers patrolling short edge segments.
const WALKER_SPOTS = [
  { x: 3.42, z: -40, range: 1.8, speed: 0.65 },
  { x: -3.42, z: -112, range: 1.8, speed: 0.7 },
  { x: 3.42, z: -164, range: 1.8, speed: 0.6 },
  { x: 3.42, z: -214, range: 1.7, speed: 0.68 },
  { x: -3.42, z: -264, range: 1.8, speed: 0.62 },
  { x: 3.42, z: -292, range: 1.7, speed: 0.7 },
  { x: 3.42, z: -342, range: 1.8, speed: 0.64 },
  { x: -3.42, z: -392, range: 1.8, speed: 0.66 },
];
for (const w of WALKER_SPOTS) addNpc('walker', w.x, w.z, { range: w.range, speed: w.speed });

// One guide at every treasure and scenic alley mouth.
for (const lane of sideLanes) {
  if (lane.kind !== 'shortcut') addNpc('guide', lane.dir * 7.5, lane.z + 1.82);
}

// Warm robed townsfolk replace the raw mannequin scans around the opening stretch.
for (const v of VISITOR_LAYOUT) addNpc('stand', v.x, v.z, { face: v.x > 0 ? -Math.PI / 2 : Math.PI / 2 });

// Kept only so coin placement stays identical to the previous layout; these
// mannequin-style stand-ins are no longer rendered or used as colliders.
const NPC_SOLIDS = proceduralNpcs.map((n) => ({
  x: n.baseX,
  z: n.baseZ,
  r: n.radius,
  walkRange: n.kind === 'walker' ? n.range : 0,
}));

// ----------------------------- Street people (lazy GLB crowd) -----------------------------
const STREET_PEOPLE_DEFS = [
  { key: 'egyptMerchant', file: 'EgyptianMerchant_Galabeya.glb', copies: 4, tint: 'light' },
  { key: 'egyptWoman', file: 'EgyptianWoman_Galabeya.glb', copies: 3, tint: 'dark' },
  { key: 'merchant', file: 'Merchant.glb', copies: 3 },
  { key: 'shopkeeper', file: 'Shopkeeper.glb', copies: 2 },
  { key: 'man', file: 'ArabMan_Thobe.glb', copies: 2 },
  { key: 'woman', file: 'ArabWoman_Abaya.glb', copies: 2 },
];
const STREET_PEOPLE_MAX_VISIBLE = STREET_PEOPLE_DEFS.reduce((sum, d) => sum + d.copies, 0); // 16
const STREET_PEOPLE_RADIUS = 70; // anything farther than this is hidden
const STREET_WALK_SPEED = 1.4; // m/s, matches the in-place Walk stride (~1.46m / 1.042s)
// Five shared galabeya colour variants per Egyptian model, applied in-shader from
// the per-clone variant index so every copy still shares geometry and materials.
const STREET_GALABEYA_PALETTE = {
  light: [0x8fc1e3, 0xf2efe4, 0xa8c9ad, 0xdcc08a, 0xc98a78],
  dark: [0x2b3036, 0x33415c, 0x3a4a35, 0x4e2a31, 0x4b3828],
};

function buildStreetPeopleLayout() {
  const rand = mulberry32(0x51ee7);
  const people = [];
  const add = (npc) => {
    const id = people.length;
    const def = STREET_PEOPLE_DEFS.find((d) => d.key === npc.type);
    const tintVariant = def && def.tint ? id % 5 : 0;
    people.push({
      id,
      phaseFrac: (id * 0.61803398875) % 1,
      scale: 0.94 + rand() * 0.1,
      tintVariant,
      galabeyaColor: def && def.tint ? STREET_GALABEYA_PALETTE[def.tint][tintVariant] : null,
      ...npc,
    });
  };

  // Egyptian merchants are the backbone of the shopfronts: Vendor loop each with
  // its own start phase (phaseFrac is unique per id; rate adds gentle variation).
  const vendorTypes = [
    'egyptMerchant', 'egyptMerchant', 'shopkeeper', 'egyptMerchant',
    'merchant', 'egyptWoman', 'egyptMerchant', 'merchant',
    'egyptMerchant', 'shopkeeper', 'egyptWoman', 'egyptMerchant',
  ];
  const vendorCount = 54;
  for (let i = 0; i < vendorCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const type = vendorTypes[i % vendorTypes.length];
    const z = -3 - i * (462 / (vendorCount - 1)) + (rand() - 0.5) * 2.0;
    const x = side * (3.02 + (rand() - 0.5) * 0.16);
    const yaw = side < 0
      ? Math.PI / 2 - 0.18 - rand() * 0.24
      : -Math.PI / 2 + 0.18 + rand() * 0.24;
    add({ type, role: 'vendor', clip: 'Vendor', baseX: x, baseZ: z, baseYaw: yaw, rate: 0.88 + rand() * 0.22 });
  }

  // Idle watchers along the shopfronts; Egyptian women are customers/sellers here.
  const idleTypes = ['egyptWoman', 'egyptWoman', 'woman', 'man', 'egyptWoman', 'woman', 'egyptWoman', 'man'];
  const idleStreet = 20;
  for (let i = 0; i < idleStreet; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const type = idleTypes[i % idleTypes.length];
    const z = -9 - i * 24 + (rand() - 0.5) * 4.5;
    const x = side * (2.92 + (rand() - 0.5) * 0.2);
    const yaw = side < 0
      ? Math.PI / 2 - 0.3 - rand() * 0.25
      : -Math.PI / 2 + 0.3 + rand() * 0.25;
    add({ type, role: 'idle', clip: 'Idle', baseX: x, baseZ: z, baseYaw: yaw, rate: 0.88 + rand() * 0.2 });
  }

  // Idle watchers at the alley-mouth corners.
  const cornerJunctions = [0, 1, 2, 3, 4, 5, 6, 7];
  const cornerTypes = ['egyptWoman', 'man', 'woman', 'egyptWoman', 'man', 'egyptWoman', 'woman', 'egyptWoman'];
  for (let k = 0; k < cornerJunctions.length; k++) {
    const dir = k % 2 === 0 ? 1 : -1;
    const type = cornerTypes[k % cornerTypes.length];
    const zj = junctionZ(cornerJunctions[k]);
    const x = dir * (5.9 + rand() * 1.2);
    const z = zj + (dir > 0 ? 1.55 : -1.55) + (rand() - 0.5) * 0.25;
    const yaw = (dir > 0 ? -Math.PI / 2 : Math.PI / 2) + (rand() - 0.5) * 0.5;
    add({ type, role: 'idle', clip: 'Idle', baseX: x, baseZ: z, baseYaw: yaw, rate: 0.86 + rand() * 0.18 });
  }

  // Walkers moving along the sides of the main street (ping-pong patrols).
  const mainWalkers = 24;
  for (let k = 0; k < mainWalkers; k++) {
    const side = k % 2 === 0 ? -1 : 1;
    const type = STREET_PEOPLE_DEFS[k % STREET_PEOPLE_DEFS.length].key;
    const x = side * (2.62 + rand() * 0.2);
    const centerZ = -10 - k * 20;
    const half = 8 + rand() * 4;
    const a = { x, z: Math.min(6, centerZ + half) };
    const b = { x, z: Math.max(-475, centerZ - half) };
    const pathLen = Math.hypot(b.x - a.x, b.z - a.z);
    const speed = STREET_WALK_SPEED * (0.92 + rand() * 0.12);
    add({
      type, role: 'walk', clip: 'Walk',
      a, b, pathLen, speed, u0: rand() * 2,
      rate: speed / STREET_WALK_SPEED,
    });
  }

  // Walkers moving through the side alleys (clear of the alley ends and portals).
  const alleyLaneIds = [1, 2, 3, 5, 7, 8, 10, 11, 13, 15, 16, 17];
  for (let k = 0; k < alleyLaneIds.length; k++) {
    const lane = sideLanes[alleyLaneIds[k]];
    if (!lane) continue;
    const type = STREET_PEOPLE_DEFS[(k + 2) % STREET_PEOPLE_DEFS.length].key;
    const zOff = (k % 2 === 0 ? 1 : -1) * (0.35 + rand() * 0.16);
    const z = lane.z + zOff;
    const a = { x: lane.dir * 4.8, z };
    const b = { x: lane.dir * 18.3, z };
    const pathLen = Math.hypot(b.x - a.x, b.z - a.z);
    const speed = STREET_WALK_SPEED * (0.9 + rand() * 0.12);
    add({
      type, role: 'walk', clip: 'Walk',
      a, b, pathLen, speed, u0: rand() * 2,
      rate: speed / STREET_WALK_SPEED,
    });
  }

  return people;
}

const STREET_PEOPLE = buildStreetPeopleLayout();

// ----------------------------- Static solids per side lane -----------------------------
const laneSolids = [];
for (const lane of sideLanes) {
  if (lane.kind === 'reward') {
    laneSolids.push({ x: lane.dir * 20.85, z: lane.z, r: 0.68, kind: 'chest', laneId: lane.id });
  } else if (lane.kind === 'scenic') {
    laneSolids.push({ x: lane.dir * 20.9, z: lane.z, r: 0.78, kind: 'fountain', laneId: lane.id });
  }
}

// ————————————————————————————— Coins —————————————————————————————
export const motes = [];

function coinBlocked(x, y, z) {
  if (!walkableAt(x, z)) return true;
  for (const o of obstacles) {
    if (obstacleContains(o, x, z, 0.16) && y < o.top + 0.42) return true;
  }
  for (const s of laneSolids) {
    const dx = x - s.x;
    const dz = z - s.z;
    const rr = s.r + 0.18;
    if (dx * dx + dz * dz <= rr * rr && y < 1.5) return true;
  }
  for (const n of NPC_SOLIDS) {
    if (Math.abs(x - n.x) >= n.r + 0.55) continue;
    const zReach = n.walkRange ? n.walkRange + 0.55 : n.r + 0.35;
    if (Math.abs(z - n.z) < zReach) return true;
  }
  return false;
}

function addCoin(x, y, z, meta = null) {
  const xi = Math.round(x * 1000) / 1000;
  const yi = Math.round(y * 1000) / 1000;
  const zi = Math.round(z * 1000) / 1000;
  if (coinBlocked(xi, yi, zi)) return -1;
  const id = motes.length;
  motes.push({ id, x: xi, y: yi, z: zi });
  if (meta && meta.rewardLane) {
    const lane = sideLanes.find((l) => l.id === meta.rewardLane);
    if (lane) lane.coinIds.push(id);
  }
  return id;
}

function nearObstacleZ(z, span = 4.0) {
  for (const o of obstacles) {
    if (Math.abs(z - o.z) < span) return true;
  }
  return false;
}

function addMainCoin(x, z, y = 0.95) {
  if (Math.abs(x) > 3.05) return -1;
  if (nearObstacleZ(z)) return -1;
  return addCoin(x, y, z);
}

// Jump arcs over every obstacle, peaking above the obstacle top.
for (const o of obstacles) {
  for (let k = 0; k < 7; k++) {
    const t = (k - 3) / 3;
    const z = o.z + 3.4 - k * 1.1333;
    const y = 1.0 + 1.6 * (1 - t * t);
    addCoin(o.x, y, z);
  }
}

// Main-street coin patterns spanning the whole road width.
let coinCursor = -7.5;
let coinBlockIdx = 0;
const COIN_TYPES = ['zigzag', 'rows', 'weave', 'sway'];
while (coinCursor > -478) {
  const type = COIN_TYPES[coinBlockIdx % COIN_TYPES.length];
  if (type === 'zigzag') {
    for (let i = 0; i < 12; i++) {
      const x = 3.0 * Math.cos((i / 10) * Math.PI);
      addMainCoin(x, coinCursor - i * 1.05);
    }
    coinCursor -= 16.5;
  } else if (type === 'rows') {
    for (let r = 0; r < 2; r++) {
      for (let k = -2; k <= 2; k++) addMainCoin(k * 1.5, coinCursor - r * 1.7, 0.95 + (r ? 0.12 : 0));
    }
    coinCursor -= 12.5;
  } else if (type === 'weave') {
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 4; k++) {
        const slot = (k + r) % 4;
        addMainCoin(-3.0 + slot * 2.0, coinCursor - r * 1.35);
      }
    }
    coinCursor -= 13.0;
  } else {
    for (let i = 0; i < 6; i++) {
      addMainCoin(Math.sin(i * 1.25) * 0.9, coinCursor - i * 1.4);
    }
    coinCursor -= 14.5;
  }
  coinBlockIdx++;
}

// Side-lane coin trails, endpoint clusters and treasure-lane coin ids.
for (const lane of sideLanes) {
  const zJ = lane.z;
  for (let k = 0; k < 8; k++) {
    const x = lane.dir * (5.6 + k * 1.8);
    const z = zJ + Math.sin(k * 1.7) * 0.38;
    addCoin(x, 0.95, z);
  }
  const clusterCx = lane.kind === 'scenic' ? lane.dir * 20.9 : lane.dir * 20.85;
  const ax = 1.55;
  const az = lane.kind === 'scenic' ? 1.05 : 1.0;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const x = clusterCx + Math.cos(a) * ax;
    const z = zJ + Math.sin(a) * az;
    const y = k % 2 === 0 ? 1.0 : 1.2;
    addCoin(x, y, z, lane.kind === 'reward' ? { rewardLane: lane.id } : null);
  }
}

export function isMuizzUnlocked() { return true; }

export function newMuizzRun() {
  const collected = new Set();
  const reported = new Set();
  return {
    collect(id) {
      if (!Number.isInteger(id) || id < 0 || id >= motes.length || collected.has(id)) return false;
      collected.add(id);
      return true;
    },
    get score() { return collected.size; },
    has(id) { return collected.has(id); },
    finished(x, d) {
      return d >= length - 1.8 && Math.abs(x) <= 6.0;
    },
    claimReadyRewards() {
      const ready = [];
      for (const lane of rewardLanes) {
        if (reported.has(lane.id)) continue;
        if (lane.coinIds.length > 0 && lane.coinIds.every((id) => collected.has(id))) {
          reported.add(lane.id);
          ready.push(lane);
        }
      }
      return ready;
    },
    laneProgress(laneId) {
      const lane = sideLanes.find((l) => l.id === laneId);
      const ids = lane && lane.coinIds ? lane.coinIds : [];
      let got = 0;
      for (const id of ids) if (collected.has(id)) got++;
      return { got, total: ids.length };
    },
  };
}

// ————————————————————————————— Runtime level —————————————————————————————
function makeCanvasTexture(draw, w = 768, h = 192) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function makeSignTexture(lane) {
  const palette = lane.kind === 'shortcut'
    ? { accent: '#62ecff', border: 'rgba(98,236,255,0.95)', bg: 'rgba(5,28,42,0.94)', sub: 'rgba(190,244,255,0.92)' }
    : lane.kind === 'reward'
      ? { accent: '#ffd46a', border: 'rgba(255,212,106,0.95)', bg: 'rgba(42,27,6,0.94)', sub: 'rgba(255,235,185,0.92)' }
      : { accent: '#ffefd2', border: 'rgba(255,239,210,0.85)', bg: 'rgba(30,22,15,0.93)', sub: 'rgba(245,225,195,0.88)' };
  return makeCanvasTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    roundRect(ctx, 8, 8, w - 16, h - 16, 30);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = palette.border;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.accent;
    ctx.font = 'bold 62px Georgia, "Times New Roman", serif';
    ctx.fillText(lane.signTitle, w / 2, h * 0.39, w - 80);
    ctx.fillStyle = palette.sub;
    ctx.font = 'bold 30px Arial, sans-serif';
    ctx.fillText(lane.signSub.toUpperCase(), w / 2, h * 0.73, w - 90);
  });
}

function makePortalTexture() {
  return makeCanvasTexture((ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.5);
    g.addColorStop(0, 'rgba(235,255,255,0.95)');
    g.addColorStop(0.28, 'rgba(95,230,255,0.72)');
    g.addColorStop(0.62, 'rgba(28,125,190,0.45)');
    g.addColorStop(1, 'rgba(4,22,48,0.12)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 4; arm++) {
      ctx.beginPath();
      ctx.strokeStyle = arm % 2 ? 'rgba(225,255,255,0.72)' : 'rgba(120,238,255,0.55)';
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const a = arm * (Math.PI / 2) + t * Math.PI * 2.4;
        const r = 8 + t * w * 0.44;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, 256, 256);
}

function makeArrowGeometry() {
  const shape = new T.Shape();
  shape.moveTo(0.95, 0);
  shape.lineTo(0.08, 0.46);
  shape.lineTo(-0.92, 0.22);
  shape.lineTo(-0.92, -0.22);
  shape.lineTo(0.08, -0.46);
  shape.closePath();
  return new T.ShapeGeometry(shape);
}

function buildObstacleVisual(o, root, G, M) {
  const g = new T.Group();
  g.position.set(o.x, 0, o.z);
  if (o.type === 'crates') {
    const base = new T.Mesh(G.box, M.wood);
    base.scale.set(1.56, 0.74, 1.36);
    base.position.y = 0.37;
    g.add(base);
    for (const sx of [-1, 1]) {
      const slat = new T.Mesh(G.box, M.woodDark);
      slat.scale.set(0.08, 0.78, 1.4);
      slat.position.set(sx * 0.78, 0.39, 0);
      g.add(slat);
    }
    for (const sz of [-1, 1]) {
      const slat = new T.Mesh(G.box, M.woodDark);
      slat.scale.set(1.62, 0.08, 0.08);
      slat.position.set(0, 0.62, sz * 0.7);
      g.add(slat);
    }
    const top = new T.Mesh(G.box, M.woodLight);
    top.scale.set(0.86, 0.31, 0.82);
    top.position.set(0.08, 0.895, -0.05);
    top.rotation.y = 0.24;
    g.add(top);
  } else if (o.type === 'pots') {
    const spots = [
      [-0.34, 0.1, 1.0],
      [0.32, -0.24, 0.94],
      [0.06, 0.34, 1.08],
      [0.36, 0.3, 0.82],
    ];
    for (const [px, pz, s] of spots) {
      const pot = new T.Mesh(G.pot, M.clay);
      pot.position.set(px, 0, pz);
      pot.scale.set(s, s * 0.97, s);
      g.add(pot);
      const rim = new T.Mesh(G.torusSmall, M.clayDark);
      rim.position.set(px, 0.61 * s, pz);
      rim.rotation.x = Math.PI / 2;
      rim.scale.setScalar(s);
      g.add(rim);
    }
  } else if (o.type === 'cart') {
    const bed = new T.Mesh(G.box, M.wood);
    bed.scale.set(1.18, 0.16, 1.95);
    bed.position.y = 0.64;
    g.add(bed);
    for (const sz of [-1, 1]) {
      const side = new T.Mesh(G.box, M.woodDark);
      side.scale.set(1.24, 0.34, 0.08);
      side.position.set(0, 0.84, sz * 0.98);
      g.add(side);
      const handle = new T.Mesh(G.box, M.woodDark);
      handle.scale.set(0.08, 0.08, 0.75);
      handle.position.set(0, 0.86, sz * 1.35);
      handle.rotation.x = sz * 0.22;
      g.add(handle);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wheel = new T.Mesh(G.wheel, M.woodDark);
        wheel.position.set(sx * 0.62, 0.34, sz * 0.62);
        wheel.rotation.y = Math.PI / 2;
        g.add(wheel);
        const hub = new T.Mesh(G.cyl, M.woodLight);
        hub.scale.set(0.1, 0.08, 0.1);
        hub.position.set(sx * 0.7, 0.34, sz * 0.62);
        g.add(hub);
      }
    }
    const goods = [
      [-0.16, 0.94, -0.46, 0.54, 0.36, 0.52, M.burlap],
      [0.22, 0.9, 0.12, 0.46, 0.3, 0.58, M.clay],
      [-0.12, 0.88, 0.48, 0.5, 0.28, 0.42, M.goldDim],
    ];
    for (const [x, y, z, w, h, d, mat] of goods) {
      const item = new T.Mesh(G.box, mat);
      item.scale.set(w, h, d);
      item.position.set(x, y, z);
      g.add(item);
    }
  } else if (o.type === 'barrier') {
    for (const sx of [-1, 1]) {
      const post = new T.Mesh(G.box, M.woodDark);
      post.scale.set(0.14, 0.84, 0.2);
      post.position.set(sx * 0.82, 0.42, 0);
      g.add(post);
      const foot = new T.Mesh(G.box, M.wood);
      foot.scale.set(0.42, 0.09, 0.46);
      foot.position.set(sx * 0.82, 0.045, 0);
      g.add(foot);
    }
    for (let i = 0; i < 5; i++) {
      const plank = new T.Mesh(G.box, i % 2 === 0 ? M.red : M.cream);
      plank.scale.set(0.4, 0.3, 0.13);
      plank.position.set(-0.8 + i * 0.4, 0.7, 0);
      plank.rotation.z = i % 2 === 0 ? 0.26 : -0.22;
      g.add(plank);
    }
  } else if (o.type === 'barrels') {
    const spots = [
      [-0.34, 0.16],
      [0.32, -0.2],
      [0.08, 0.34],
    ];
    for (const [px, pz] of spots) {
      const barrel = new T.Mesh(G.cyl, M.wood);
      barrel.scale.set(0.6, 0.86, 0.6);
      barrel.position.set(px, 0.43, pz);
      g.add(barrel);
      for (const hy of [0.2, 0.64]) {
        const hoop = new T.Mesh(G.cyl, M.iron);
        hoop.scale.set(0.64, 0.055, 0.64);
        hoop.position.set(px, hy, pz);
        g.add(hoop);
      }
    }
  }
  root.add(g);

  // Warning ring, beacon and approach chevrons.
  const ring = new T.Mesh(G.ring, M.amberRing);
  const ringScale = o.shape === 'circle' ? o.r * 1.25 : Math.max(o.hx, o.hz) * 1.3;
  ring.position.set(o.x, 0.035, o.z);
  ring.rotation.x = -Math.PI / 2;
  ring.scale.setScalar(ringScale);
  ring.renderOrder = 3;
  root.add(ring);
  const beacon = new T.Mesh(G.beacon, M.amberSolid);
  beacon.position.set(o.x, o.top + 1.22, o.z);
  beacon.renderOrder = 4;
  root.add(beacon);
  for (const dz of [4.1, 6.35]) {
    const arrow = new T.Mesh(G.arrow, M.amberArrow);
    arrow.position.set(o.x, 0.04, o.z + dz);
    arrow.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    arrow.scale.setScalar(0.9);
    arrow.renderOrder = 3;
    root.add(arrow);
  }
  return { ring, beacon, ringScale };
}

function buildFinish(root, G, M) {
  const group = new T.Group();
  group.name = 'muizz-finish';
  const z = -484.5;
  for (const sx of [-1, 1]) {
    const post = new T.Mesh(G.box, M.stoneGold);
    post.scale.set(0.42, 4.2, 0.42);
    post.position.set(sx * 3.3, 2.1, z);
    group.add(post);
    const cap = new T.Mesh(G.box, M.gold);
    cap.scale.set(0.62, 0.26, 0.62);
    cap.position.set(sx * 3.3, 4.32, z);
    group.add(cap);
  }
  const beam = new T.Mesh(G.box, M.gold);
  beam.scale.set(7.4, 0.42, 0.5);
  beam.position.set(0, 4.35, z);
  group.add(beam);
  const innerBeam = new T.Mesh(G.box, M.stoneGold);
  innerBeam.scale.set(6.4, 0.2, 0.34);
  innerBeam.position.set(0, 3.98, z);
  group.add(innerBeam);
  const ring = new T.Mesh(G.finishRing, M.goldRing);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.04, -484.2);
  ring.renderOrder = 3;
  group.add(ring);
  const ring2 = new T.Mesh(G.finishRingInner, M.goldRingSoft);
  ring2.rotation.x = -Math.PI / 2;
  ring2.position.set(0, 0.045, -484.2);
  ring2.renderOrder = 3;
  group.add(ring2);
  const lanternSpots = [-2.2, 0, 2.2];
  for (let i = 0; i < lanternSpots.length; i++) {
    const lantern = new T.Mesh(G.lantern, M.goldGlow);
    lantern.position.set(lanternSpots[i], 3.55 - (i === 1 ? 0.12 : 0), z + 0.02);
    group.add(lantern);
  }
  root.add(group);
  return { group, ring, ring2 };
}

// ————————————————————————————— Side lane visuals —————————————————————————————
const KIND_COLORS = {
  shortcut: 0x52e6ff,
  reward: 0xffcf5c,
  scenic: 0xffedc8,
};

function buildSideLaneVisuals(additions, G, M) {
  const signs = [];
  const portals = [];
  const chests = new Map();
  const fountains = [];
  const portalTex = makePortalTexture();
  const portalMat = new T.MeshBasicMaterial({
    map: portalTex,
    transparent: true,
    opacity: 0.92,
    side: T.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });

  for (const lane of sideLanes) {
    const zJ = lane.z;
    const dir = lane.dir;
    const color = KIND_COLORS[lane.kind];

    // Overhead sign on the building corner above the alley mouth.
    const signTex = makeSignTexture(lane);
    const signMat = new T.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: false, side: T.DoubleSide });
    const sign = new T.Mesh(G.sign, signMat);
    sign.position.set(dir * 6.35, 3.82, zJ + 2.57);
    additions.add(sign);
    signs.push({ mesh: sign, tex: signTex, mat: signMat });

    // Ground arrow pointing into the alley.
    const arrowMat = new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.62,
      side: T.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const arrow = new T.Mesh(G.arrow, arrowMat);
    arrow.position.set(dir * 4.95, 0.038, zJ);
    arrow.rotation.x = -Math.PI / 2;
    arrow.scale.set(dir > 0 ? 0.85 : -0.85, 0.85, 1);
    arrow.renderOrder = 3;
    additions.add(arrow);

    if (lane.kind === 'shortcut') {
      const pivot = new T.Group();
      pivot.position.set(lane.portalX, 1.36, zJ);
      pivot.rotation.y = Math.PI / 2;
      const ringMat = new T.MeshStandardMaterial({
        color: 0x64e8ff,
        emissive: 0x2bc7ff,
        emissiveIntensity: 1.5,
        roughness: 0.3,
        metalness: 0.25,
      });
      const ring = new T.Mesh(G.portalRing, ringMat);
      pivot.add(ring);
      const disc = new T.Mesh(G.portalDisc, portalMat);
      disc.position.z = 0.01;
      pivot.add(disc);
      const discBack = new T.Mesh(G.portalDisc, portalMat);
      discBack.position.z = -0.01;
      discBack.rotation.y = Math.PI;
      pivot.add(discBack);
      additions.add(pivot);
      portals.push({ laneId: lane.id, x: lane.portalX, z: zJ, pivot, ring, disc, ringMat, phase: portals.length * 1.3 });
    } else if (lane.kind === 'reward') {
      const chest = new T.Group();
      chest.position.set(lane.dir * 20.85, 0, zJ);
      if (lane.dir < 0) chest.rotation.y = Math.PI;

      const base = new T.Mesh(G.box, M.chestWood);
      base.scale.set(0.66, 0.52, 1.02);
      base.position.y = 0.27;
      chest.add(base);
      for (const sx of [-1, 1]) {
        const band = new T.Mesh(G.box, M.gold);
        band.scale.set(0.7, 0.56, 0.08);
        band.position.set(0, 0.27, sx * 0.42);
        chest.add(band);
      }
      const frontPlate = new T.Mesh(G.box, M.gold);
      frontPlate.scale.set(0.06, 0.2, 0.22);
      frontPlate.position.set(-0.345, 0.34, 0);
      chest.add(frontPlate);
      const lidPivot = new T.Group();
      lidPivot.position.set(0.33, 0.54, 0);
      const lid = new T.Mesh(G.box, M.chestWood);
      lid.scale.set(0.68, 0.2, 1.04);
      lid.position.set(-0.33, 0.09, 0);
      lidPivot.add(lid);
      for (const sz of [-1, 1]) {
        const trim = new T.Mesh(G.box, M.gold);
        trim.scale.set(0.72, 0.24, 0.08);
        trim.position.set(-0.33, 0.09, sz * 0.43);
        lidPivot.add(trim);
      }
      const glow = new T.Mesh(G.box, M.goldGlow);
      glow.scale.set(0.56, 0.06, 0.9);
      glow.position.set(0, 0.54, 0);
      glow.visible = false;
      chest.add(glow);
      chest.add(lidPivot);
      const halo = new T.Mesh(G.chestRing, M.goldRingSoft);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.04;
      halo.renderOrder = 3;
      chest.add(halo);
      // Tall hovering marker so the chest reads above the runner's head while approaching.
      const marker = new T.Mesh(G.beacon, M.goldGlow);
      marker.position.y = 2.75;
      marker.scale.setScalar(1.5);
      marker.renderOrder = 4;
      chest.add(marker);
      const markerStem = new T.Mesh(G.cyl, M.goldRingSoft);
      markerStem.scale.set(0.045, 1.25, 0.045);
      markerStem.position.y = 1.85;
      markerStem.renderOrder = 3;
      chest.add(markerStem);
      additions.add(chest);
      chests.set(lane.id, {
        laneId: lane.id,
        group: chest,
        lidPivot,
        glow,
        halo,
        marker,
        markerStem,
        opened: false,
        openT: 0,
        phase: chests.size * 1.1,
      });
    } else {
      const fountain = new T.Group();
      fountain.position.set(dir * 20.9, 0, zJ);
      const basin = new T.Mesh(G.basin, M.stone);
      basin.position.y = 0.18;
      fountain.add(basin);
      const rim = new T.Mesh(G.basinRim, M.stoneLight);
      rim.position.y = 0.36;
      rim.rotation.x = Math.PI / 2;
      fountain.add(rim);
      const pedestal = new T.Mesh(G.cyl, M.stone);
      pedestal.scale.set(0.28, 0.72, 0.28);
      pedestal.position.y = 0.68;
      fountain.add(pedestal);
      const bowl = new T.Mesh(G.bowl, M.stoneLight);
      bowl.position.y = 1.04;
      fountain.add(bowl);
      const water = new T.Mesh(G.water, M.water);
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.38;
      fountain.add(water);
      const waterTop = new T.Mesh(G.waterTop, M.waterLight);
      waterTop.rotation.x = -Math.PI / 2;
      waterTop.position.y = 1.12;
      fountain.add(waterTop);
      const finial = new T.Mesh(G.smallSphere, M.stoneLight);
      finial.position.y = 1.32;
      fountain.add(finial);
      const ripple = new T.Mesh(G.ripple, M.water);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 0.385;
      ripple.renderOrder = 3;
      fountain.add(ripple);
      // Soft floating water-drop marker visible from down the alley.
      const marker = new T.Mesh(G.beacon, M.waterLight);
      marker.position.y = 2.65;
      marker.scale.setScalar(1.35);
      marker.renderOrder = 4;
      fountain.add(marker);
      additions.add(fountain);
      fountains.push({ laneId: lane.id, group: fountain, water, waterTop, ripple, marker, phase: fountains.length * 0.9 });
    }
  }
  return { signs, portals, chests, fountains, portalTex, portalMat };
}

// ----------------------------- Level creation -----------------------------
function buildSharedGeometry() {
  const G = {};
  G.box = new T.BoxGeometry(1, 1, 1);
  const potPts = [
    new T.Vector2(0.0, 0.0),
    new T.Vector2(0.16, 0.0),
    new T.Vector2(0.22, 0.08),
    new T.Vector2(0.3, 0.24),
    new T.Vector2(0.34, 0.4),
    new T.Vector2(0.3, 0.56),
    new T.Vector2(0.27, 0.62),
    new T.Vector2(0.31, 0.64),
    new T.Vector2(0.27, 0.66),
    new T.Vector2(0.23, 0.62),
  ];
  G.pot = new T.LatheGeometry(potPts, 14);
  G.torusSmall = new T.TorusGeometry(0.27, 0.035, 6, 16);
  G.wheel = new T.CylinderGeometry(0.34, 0.34, 0.12, 14);
  G.cyl = new T.CylinderGeometry(1, 1, 1, 14);
  G.ring = new T.RingGeometry(0.8, 1.0, 40);
  G.beacon = new T.OctahedronGeometry(0.17, 0);
  G.arrow = makeArrowGeometry();
  G.finishRing = new T.RingGeometry(2.35, 2.75, 56);
  G.finishRingInner = new T.RingGeometry(1.25, 1.42, 40);
  G.lantern = new T.SphereGeometry(0.15, 10, 8);
  G.sign = new T.PlaneGeometry(2.7, 0.675);
  G.portalRing = new T.TorusGeometry(0.98, 0.075, 8, 36);
  G.portalDisc = new T.CircleGeometry(0.98, 32);
  G.chestRing = new T.RingGeometry(0.68, 0.84, 32);
  G.basin = new T.CylinderGeometry(0.74, 0.84, 0.36, 20);
  G.basinRim = new T.TorusGeometry(0.78, 0.06, 8, 24);
  G.bowl = new T.CylinderGeometry(0.44, 0.2, 0.16, 16);
  G.water = new T.CircleGeometry(0.72, 24);
  G.waterTop = new T.CircleGeometry(0.38, 20);
  G.smallSphere = new T.SphereGeometry(0.09, 10, 8);
  G.ripple = new T.RingGeometry(0.2, 0.28, 24);
  return G;
}

function buildSharedMaterials() {
  const std = (color, opts = {}) => new T.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...opts });
  const basic = (color, opts = {}) => new T.MeshBasicMaterial({ color, toneMapped: false, ...opts });
  const M = {};
  M.wood = std(0x8a5a33);
  M.woodDark = std(0x5a3820);
  M.woodLight = std(0xb98a58);
  M.clay = std(0xb85c38);
  M.clayDark = std(0x8a3f25);
  M.burlap = std(0xc2a36b);
  M.goldDim = std(0x9a7a32, { metalness: 0.4, roughness: 0.55 });
  M.red = std(0xc0392b);
  M.cream = std(0xf1e3c8);
  M.iron = std(0x3b3f46, { metalness: 0.65, roughness: 0.5 });
  M.amberRing = basic(0xffb347, { transparent: true, opacity: 0.85, side: T.DoubleSide, depthWrite: false });
  M.amberSolid = basic(0xffc04d);
  M.amberArrow = basic(0xffb347, { transparent: true, opacity: 0.58, side: T.DoubleSide, depthWrite: false });
  M.stone = std(0xb7ab97, { roughness: 0.95 });
  M.stoneLight = std(0xd8cfbd, { roughness: 0.9 });
  M.stoneGold = std(0xc9a86a, { roughness: 0.7, metalness: 0.2 });
  M.gold = std(0xffc65c, { metalness: 0.75, roughness: 0.3, emissive: 0x6b4400, emissiveIntensity: 0.35 });
  M.goldGlow = basic(0xffe08a);
  M.goldRing = basic(0xffd36a, { transparent: true, opacity: 0.78, side: T.DoubleSide, depthWrite: false });
  M.goldRingSoft = basic(0xffe7a8, { transparent: true, opacity: 0.4, side: T.DoubleSide, depthWrite: false });
  M.chestWood = std(0x6b3f20, { roughness: 0.8 });
  M.water = std(0x3b8fb5, { transparent: true, opacity: 0.82, roughness: 0.15, metalness: 0.1 });
  M.waterLight = std(0x9fe0f0, { emissive: 0x2a7f9e, emissiveIntensity: 0.4, transparent: true, opacity: 0.9, roughness: 0.2 });
  return M;
}

const VISITOR_NAMES = /^visitor-(\d+)$/;

export async function createMuizz(scene, url) {
  const oldBackground = scene.background;
  const oldFog = scene.fog;
  let disposed = false;
  const root = new T.Group();
  root.name = 'muizz-level';
  scene.add(root);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;
  model.name = 'muizz-model';
  root.add(model);
  model.updateMatrixWorld(true);

  // --- Re-layout the uploaded street at runtime ---
  const visitorNodes = [];
  const box = new T.Box3();
  const shiftableMainNode = (name) => {
    if (/^(lane$|run-\d+|turn-|court$|arrival-)/.test(name)) return false;
    if (/^(hara-|arch-|link-)/.test(name)) return false;
    if (/^(mosque|minaret|cupola|portal$|gate$)/.test(name)) return false;
    if (VISITOR_NAMES.test(name)) return false;
    return true;
  };
  for (const child of [...model.children]) {
    const name = child.name || '';
    box.setFromObject(child);
    const empty = box.isEmpty();
    const cx = empty ? 0 : (box.min.x + box.max.x) * 0.5;
    const cz = empty ? 0 : (box.min.z + box.max.z) * 0.5;
    if (VISITOR_NAMES.test(name)) {
      // The uploaded scans read as bare mannequins; hide them and let the
      // lazy-loading GLB street people populate the street instead.
      child.visible = false;
      continue;
    }
    if (/^hara-.*a$/.test(name)) { child.position.z -= 0.5; continue; }
    if (/^hara-.*b$/.test(name)) { child.position.z += 0.5; continue; }
    if (name === 'lane' || /^run-\d+$/.test(name)) {
      child.scale.x *= FLOOR_SCALE_X;
      continue;
    }
    if (shiftableMainNode(name) && Math.abs(cx) > 0.05) {
      child.position.x += Math.sign(cx) * SHIFT;
    }
  }
  model.updateMatrixWorld(true);

  const modelTextures = new Set();
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap']) {
        if (m[key]) modelTextures.add(m[key]);
      }
    }
  });

  // Warm local lighting so the shaded street reads clearly without extra shadow maps.
  const hemiLocal = new T.HemisphereLight(0xffe9cc, 0x8a6a4a, 0.55);
  root.add(hemiLocal);
  const sunLocal = new T.DirectionalLight(0xffdfb0, 0.9);
  sunLocal.position.set(6, 22, 14);
  root.add(sunLocal);
  root.add(sunLocal.target);
  const fillLocal = new T.DirectionalLight(0xbfd4ff, 0.35);
  fillLocal.position.set(-8, 12, -6);
  root.add(fillLocal);
  root.add(fillLocal.target);

  scene.background = new T.Color(0xe9c29b);
  scene.fog = new T.FogExp2(0xe6c4a4, 0.0022);

  const G = buildSharedGeometry();
  const M = buildSharedMaterials();
  const additions = new T.Group();
  additions.name = 'muizz-additions';
  root.add(additions);

  const finish = buildFinish(additions, G, M);
  const obstacleVisuals = obstacles.map((o) => ({ o, ...buildObstacleVisual(o, additions, G, M) }));
  const laneVisuals = buildSideLaneVisuals(additions, G, M);

  let shortcutCooldown = 0;
  let rewardsOpened = 0;

  function groundAt(x, z) {
    let y = 0;
    for (const o of obstacles) {
      if (obstacleContains(o, x, z, -0.06) && o.top > y) y = o.top;
    }
    return y;
  }

  function collide(x, z, radius = 0.34, feetY = 0) {
    if (!walkableAt(x, z)) return true;
    for (const o of obstacles) {
      if (feetY < o.top - 0.16 && obstacleContains(o, x, z, radius)) return true;
    }
    for (const s of laneSolids) {
      const dx = x - s.x;
      const dz = z - s.z;
      const rr = s.r + radius;
      if (dx * dx + dz * dz <= rr * rr) return true;
    }
    // Street people are decorative only; they never block the runner.
    return false;
  }

  function nearestObstacleAhead(x, z, maxAhead = 14) {
    let best = null;
    for (const o of obstacles) {
      const dz = z - o.z;
      if (dz < -0.4 || dz > maxAhead) continue;
      if (!best || dz < best.distance) {
        let side = 'center';
        if (o.x < x - 0.5) side = 'left';
        else if (o.x > x + 0.5) side = 'right';
        best = { id: o.id, label: o.label, distance: Math.max(0, dz), side, top: o.top, x: o.x, z: o.z };
      }
    }
    return best;
  }

  function checkShortcut(x, z) {
    if (shortcutCooldown > 0) return null;
    for (const p of laneVisuals.portals) {
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz <= 1.15 * 1.15) {
        const lane = sideLanes.find((l) => l.id === p.laneId);
        if (!lane || !Number.isFinite(lane.targetZ)) continue;
        shortcutCooldown = 1.4;
        return { laneId: lane.id, label: lane.label, skipMeters: lane.skipMeters, x: 0, y: 0, z: lane.targetZ };
      }
    }
    return null;
  }

  function clampCamera(focus, desired) {
    const dx = desired.x - focus.x;
    const dy = desired.y - focus.y;
    const dz = desired.z - focus.z;
    const steps = 28;
    let lo = 0;
    let blocked = false;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (cameraAllowedAt(focus.x + dx * t, focus.z + dz * t)) lo = t;
      else { blocked = true; break; }
    }
    if (blocked) {
      let hi = Math.min(1, lo + 1 / steps);
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) * 0.5;
        if (cameraAllowedAt(focus.x + dx * mid, focus.z + dz * mid)) lo = mid;
        else hi = mid;
      }
      lo = Math.max(0.12, lo - 0.012);
    }
    const t = Math.min(1, lo);
    desired.x = focus.x + dx * t;
    desired.y = Math.max(0.62, focus.y + dy * t);
    desired.z = focus.z + dz * t;
    return desired;
  }

  function openReward(laneId) {
    const chest = laneVisuals.chests.get(laneId);
    if (!chest || chest.opened) return false;
    chest.opened = true;
    rewardsOpened += 1;
    return true;
  }

  function resetRewards() {
    for (const chest of laneVisuals.chests.values()) {
      chest.opened = false;
      chest.openT = 0;
      chest.lidPivot.rotation.z = 0;
      chest.glow.visible = false;
      chest.halo.visible = true;
      chest.halo.scale.setScalar(1);
      if (chest.marker) chest.marker.visible = true;
      if (chest.markerStem) chest.markerStem.visible = true;
    }
    shortcutCooldown = 0;
    rewardsOpened = 0;
  }

  // ----------------------------- Lazy GLB street people -----------------------------
  const peopleRoot = new T.Group();
  peopleRoot.name = 'muizz-people';
  root.add(peopleRoot);
  let peopleState = null;

  function disposePeopleSource(item) {
    if (!item) return;
    const geoSet = new Set();
    const matSet = new Set();
    const texSet = new Set();
    item.scene.traverse((o) => {
      if (!o.isMesh && !o.isSkinnedMesh) return;
      if (o.geometry) geoSet.add(o.geometry);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        matSet.add(m);
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap']) {
          if (m[key]) texSet.add(m[key]);
        }
      }
    });
    for (const g of geoSet) { try { g.dispose(); } catch {} }
    for (const m of matSet) { try { m.dispose(); } catch {} }
    for (const t of texSet) { try { t.dispose(); } catch {} }
  }

  // Recolour the galabeya texture region in-shader using a per-clone variant
  // encoded in the clone's tiny root Y offset. Materials stay shared per model.
  function applyGalabeyaTint(sceneRoot, mode) {
    const seen = new Set();
    sceneRoot.traverse((o) => {
      if (!o.isMesh && !o.isSkinnedMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of mats) {
        if (!mat || seen.has(mat)) continue;
        seen.add(mat);
        mat.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying float vGalabeyaVariant;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGalabeyaVariant = clamp(floor(modelMatrix[3].y * 2000.0 + 0.5), 0.0, 4.0);');
          if (mode === 'light') {
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>
varying float vGalabeyaVariant;
vec3 muizzGalabeyaTarget(float idx) {
  if (idx < 1.5) return vec3(0.93, 0.90, 0.80);
  if (idx < 2.5) return vec3(0.48, 0.70, 0.54);
  if (idx < 3.5) return vec3(0.78, 0.60, 0.36);
  return vec3(0.62, 0.33, 0.27);
}`)
              .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 c = diffuseColor.rgb;
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float mask = smoothstep(0.015, 0.09, c.b - c.r) * smoothstep(0.08, 0.35, luma);
  if (vGalabeyaVariant > 0.5) {
    vec3 target = muizzGalabeyaTarget(vGalabeyaVariant);
    float fold = clamp(luma * 1.65, 0.0, 1.35);
    diffuseColor.rgb = mix(c, target * fold, mask);
  }
}`);
          } else if (mode === 'dark') {
            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>
varying float vGalabeyaVariant;
vec3 muizzGalabeyaTarget(float idx) {
  if (idx < 1.5) return vec3(0.055, 0.085, 0.20);
  if (idx < 2.5) return vec3(0.07, 0.10, 0.05);
  if (idx < 3.5) return vec3(0.14, 0.04, 0.055);
  return vec3(0.12, 0.075, 0.04);
}`)
              .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 c = diffuseColor.rgb;
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  float chroma = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  float mask = (1.0 - smoothstep(0.02, 0.12, luma)) * (1.0 - smoothstep(0.02, 0.10, chroma));
  if (vGalabeyaVariant > 0.5) {
    vec3 target = muizzGalabeyaTarget(vGalabeyaVariant);
    float fold = clamp(luma * 28.0, 0.35, 1.7);
    diffuseColor.rgb = mix(c, target * fold, mask);
  }
}`);
          }
        };
        mat.customProgramCacheKey = () => `muizz-galabeya-${mode}`;
        mat.needsUpdate = true;
      }
    });
  }

  async function loadStreetPeople() {
    const slash = url.lastIndexOf('/');
    const peopleBase = url.slice(0, slash + 1) + 'people/';
    const loaded = await Promise.all(STREET_PEOPLE_DEFS.map(async (def, typeIndex) => {
      try {
        const gltf = await new GLTFLoader().loadAsync(peopleBase + def.file);
        const clips = {};
        for (const clip of (gltf.animations || [])) clips[clip.name] = clip;
        if (!clips.Idle || !clips.Walk || !clips.Vendor) {
          console.warn('[Muizz] street person missing clips:', def.file, (gltf.animations || []).map((a) => a.name));
          disposePeopleSource({ scene: gltf.scene });
          return null;
        }
        gltf.scene.traverse((o) => {
          if (o.isMesh || o.isSkinnedMesh) {
            o.castShadow = false;
            o.receiveShadow = false;
            o.frustumCulled = false;
          }
        });
        if (def.tint) applyGalabeyaTint(gltf.scene, def.tint);
        return { def, typeIndex, scene: gltf.scene, clips };
      } catch (err) {
        console.warn('[Muizz] street person failed to load:', def.file, err);
        return null;
      }
    }));
    if (disposed) {
      for (const item of loaded) if (item) disposePeopleSource(item);
      return;
    }

    const slots = [];
    const slotsByType = STREET_PEOPLE_DEFS.map(() => []);
    const logicalByType = STREET_PEOPLE_DEFS.map(() => []);
    for (const npc of STREET_PEOPLE) {
      const typeIndex = STREET_PEOPLE_DEFS.findIndex((d) => d.key === npc.type);
      if (typeIndex >= 0) logicalByType[typeIndex].push(npc);
    }
    for (const item of loaded) {
      if (!item) continue;
      for (let copy = 0; copy < item.def.copies; copy++) {
        const personRoot = cloneSkinned(item.scene);
        personRoot.name = `muizz-person-${item.def.key}-${copy}`;
        personRoot.visible = false;
        personRoot.position.set(0, 0, 0);
        personRoot.rotation.set(0, 0, 0);
        personRoot.scale.setScalar(1);
        const mixer = new T.AnimationMixer(personRoot);
        const actions = {
          Idle: mixer.clipAction(item.clips.Idle),
          Walk: mixer.clipAction(item.clips.Walk),
          Vendor: mixer.clipAction(item.clips.Vendor),
        };
        for (const action of Object.values(actions)) {
          action.setLoop(T.LoopRepeat, Infinity);
          action.clampWhenFinished = false;
        }
        const slot = {
          typeIndex: item.typeIndex,
          copyIndex: copy,
          root: personRoot,
          mixer,
          actions,
          currentNpc: null,
          action: null,
        };
        peopleRoot.add(personRoot);
        slots.push(slot);
        slotsByType[item.typeIndex].push(slot);
      }
    }
    if (!slots.length) return;
    peopleState = { slots, slotsByType, logicalByType };
    peopleRoot.userData.loaded = true;
    peopleRoot.userData.poolSize = slots.length;
    peopleRoot.userData.maxVisible = STREET_PEOPLE_MAX_VISIBLE;
    peopleRoot.userData.maxDistance = STREET_PEOPLE_RADIUS;
    peopleRoot.userData.logicalCount = STREET_PEOPLE.length;
  }

  function deactivatePeopleSlot(slot) {
    if (slot.currentNpc) {
      try { slot.mixer.stopAllAction(); } catch {}
      slot.currentNpc = null;
      slot.action = null;
    }
    slot.root.visible = false;
  }

  function activatePeopleSlot(slot, npc) {
    if (slot.currentNpc === npc) return;
    try { slot.mixer.stopAllAction(); } catch {}
    const action = slot.actions[npc.clip];
    if (!action) {
      slot.currentNpc = null;
      slot.action = null;
      slot.root.visible = false;
      return;
    }
    action.reset();
    action.setLoop(T.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    action.enabled = true;
    action.setEffectiveTimeScale(1);
    action.setEffectiveWeight(1);
    action.play();
    slot.currentNpc = npc;
    slot.action = action;
    slot.root.visible = true;
    slot.root.name = `muizz-person-${npc.type}-${slot.copyIndex}-${npc.role}`;
    slot.root.userData.personType = npc.type;
    slot.root.userData.role = npc.role;
    slot.root.userData.clip = npc.clip;
    slot.root.userData.npcId = npc.id;
    slot.root.userData.phaseFrac = npc.phaseFrac;
    slot.root.userData.galabeyaVariant = npc.tintVariant;
    slot.root.userData.galabeyaColor = npc.galabeyaColor;
  }

  function computeStreetPersonPose(npc, elapsed) {
    if (npc.role === 'walk') {
      const { a, b, speed, u0 } = npc;
      const len = Math.max(0.001, npc.pathLen);
      let u = (u0 + (elapsed * speed) / len) % 2;
      if (u < 0) u += 2;
      const forward = u < 1;
      const t = forward ? u : 2 - u;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      npc.x = a.x + dx * t;
      npc.z = a.z + dz * t;
      const sgn = forward ? 1 : -1;
      npc.yaw = Math.atan2(dx * sgn, dz * sgn);
    } else {
      npc.x = npc.baseX;
      npc.z = npc.baseZ;
      npc.yaw = npc.baseYaw;
    }
  }

  function updateStreetPeople(elapsed, dt, playerPos) {
    if (!peopleState) return;
    const px = playerPos ? playerPos.x : 0;
    const pz = playerPos ? playerPos.z : 0;
    for (const npc of STREET_PEOPLE) computeStreetPersonPose(npc, elapsed);
    const r2 = STREET_PEOPLE_RADIUS * STREET_PEOPLE_RADIUS;
    for (let typeIndex = 0; typeIndex < STREET_PEOPLE_DEFS.length; typeIndex++) {
      const slots = peopleState.slotsByType[typeIndex];
      if (!slots || !slots.length) continue;
      const candidates = [];
      for (const npc of peopleState.logicalByType[typeIndex]) {
        const dx = npc.x - px;
        const dz = npc.z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 <= r2) candidates.push({ npc, d2 });
      }
      candidates.sort((a, b) => a.d2 - b.d2 || a.npc.id - b.npc.id);
      const chosen = candidates.slice(0, slots.length).map((c) => c.npc);
      const chosenSet = new Set(chosen);
      for (const slot of slots) {
        if (slot.currentNpc && !chosenSet.has(slot.currentNpc)) deactivatePeopleSlot(slot);
      }
      for (const npc of chosen) {
        if (slots.some((s) => s.currentNpc === npc)) continue;
        const free = slots.find((s) => !s.currentNpc);
        if (!free) continue;
        activatePeopleSlot(free, npc);
      }
      for (const slot of slots) {
        const npc = slot.currentNpc;
        if (!npc) { slot.root.visible = false; continue; }
        const tintY = npc.galabeyaColor != null ? npc.tintVariant * 0.0005 : 0;
        slot.root.position.set(npc.x, tintY, npc.z);
        slot.root.rotation.set(0, npc.yaw, 0);
        slot.root.scale.setScalar(npc.scale);
        const duration = slot.action.getClip().duration || 1;
        let t = (elapsed * npc.rate + npc.phaseFrac * duration) % duration;
        if (t < 0) t += duration;
        slot.action.time = t;
        slot.mixer.update(0);
      }
    }
  }

  function update(elapsed, dt, playerPos) {
    shortcutCooldown = Math.max(0, shortcutCooldown - dt);

    for (const p of laneVisuals.portals) {
      p.ring.rotation.z = elapsed * 1.35 + p.phase;
      p.disc.rotation.z = -elapsed * 2.1 + p.phase;
      p.pivot.scale.setScalar(1 + Math.sin(elapsed * 2.6 + p.phase) * 0.045);
      p.ringMat.emissiveIntensity = 1.35 + Math.sin(elapsed * 3.1 + p.phase) * 0.35;
    }

    for (const v of obstacleVisuals) {
      const pulse = 1 + Math.sin(elapsed * 3.4 + v.o.id * 0.9) * 0.09;
      v.ring.scale.setScalar(v.ringScale * pulse);
      v.beacon.position.y = v.o.top + 1.22 + Math.sin(elapsed * 2.7 + v.o.id) * 0.13;
      v.beacon.rotation.set(Math.sin(elapsed * 1.3 + v.o.id) * 0.25, elapsed * 1.7 + v.o.id * 0.8, 0);
    }

    for (const chest of laneVisuals.chests.values()) {
      const target = chest.opened ? 1 : 0;
      if (dt > 0) chest.openT += (target - chest.openT) * Math.min(1, dt * 6.5);
      else chest.openT = target;
      chest.lidPivot.rotation.z = -chest.openT * 1.15;
      chest.glow.visible = chest.openT > 0.12;
      chest.halo.visible = chest.openT < 0.65;
      const hs = (1 + Math.sin(elapsed * 2.4 + chest.phase) * 0.07) * (1 + chest.openT * 0.35);
      chest.halo.scale.setScalar(hs);
      chest.halo.rotation.z = elapsed * 0.35 + chest.phase;
      if (chest.marker) {
        chest.marker.visible = chest.openT < 0.55;
        chest.marker.position.y = 2.75 + Math.sin(elapsed * 2.2 + chest.phase) * 0.12 + chest.openT * 0.6;
        chest.marker.rotation.y = elapsed * 1.5 + chest.phase;
        chest.marker.scale.setScalar(1.5 * (1 + Math.sin(elapsed * 3 + chest.phase) * 0.08));
      }
      if (chest.markerStem) chest.markerStem.visible = chest.openT < 0.35;
    }

    for (const f of laneVisuals.fountains) {
      const t = elapsed * 1.8 + f.phase;
      f.water.position.y = 0.38 + Math.sin(t) * 0.012;
      f.waterTop.position.y = 1.12 + Math.sin(t * 1.3) * 0.02;
      f.waterTop.scale.setScalar(1 + Math.sin(t * 1.7) * 0.06);
      const rp = ((elapsed * 0.6 + f.phase) % 1 + 1) % 1;
      f.ripple.scale.setScalar(0.65 + rp * 2.4);
      f.ripple.position.y = 0.39;
      if (f.marker) {
        f.marker.position.y = 2.65 + Math.sin(elapsed * 2 + f.phase) * 0.12;
        f.marker.rotation.y = elapsed * 1.2 + f.phase;
      }
    }

    finish.ring.rotation.z = elapsed * 0.3;
    finish.ring2.rotation.z = -elapsed * 0.45;
    finish.ring.scale.setScalar(1 + Math.sin(elapsed * 2.1) * 0.03);
    finish.ring2.scale.setScalar(1 + Math.sin(elapsed * 2.1 + 1.2) * 0.04);

    updateStreetPeople(elapsed, dt, playerPos);

    for (const v of visitorNodes) {
      v.node.rotation.y = v.baseRotY + Math.sin(elapsed * 0.8 + v.phase) * 0.08;
      v.node.position.y = Math.sin(elapsed * 1.3 + v.phase) * 0.012;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (peopleState) {
      for (const slot of peopleState.slots) {
        try { slot.mixer.stopAllAction(); slot.mixer.uncacheRoot(slot.root); } catch {}
      }
      peopleState = null;
    }
    const geoSet = new Set();
    const matSet = new Set();
    const texSet = new Set(modelTextures);
    root.traverse((o) => {
      if (!o.isMesh && !o.isInstancedMesh) return;
      if (o.geometry) geoSet.add(o.geometry);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        matSet.add(m);
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap']) {
          if (m[key]) texSet.add(m[key]);
        }
      }
    });
    for (const g of geoSet) { try { g.dispose(); } catch {} }
    for (const m of matSet) { try { m.dispose(); } catch {} }
    for (const t of texSet) { try { t.dispose(); } catch {} }
    root.removeFromParent();
    scene.background = oldBackground;
    scene.fog = oldFog;
  }

  // Fetch the street people only after the Muizz map itself is ready.
  loadStreetPeople().catch((err) => console.warn('[Muizz] street people load failed:', err));

  // Give the new additions their first pose immediately.
  update(0, 0, null);

  return {
    root,
    model,
    length,
    textures: [...modelTextures],
    groundAt,
    collide,
    checkShortcut,
    nearestObstacleAhead,
    openReward,
    resetRewards,
    update,
    dispose,
    clampCamera,
    walkableAt,
    get rewardsOpened() { return rewardsOpened; },
  };
}
