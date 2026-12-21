import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  clamp,
  createGlowTexture,
  createNoiseTexture,
  lerp,
  mulberry32,
  paintGeometry,
  prepareForMerge,
  smoothstep,
} from './utils.js';

export const GOAL_DISTANCE = 720;
export const ISLAND_COUNT = 65;
export const FINISH_Z = -726;
export const GATE_Z = -720.2;
const SPACING = -FINISH_Z / (ISLAND_COUNT - 1); // 11.34375 m between island centres
const TAU = Math.PI * 2;

// ————————————————————————————————————————————————————————————————
//  Island maths (shared by geometry, props, physics and collectibles)
// ————————————————————————————————————————————————————————————————

export function shapeFactor(theta, island) {
  return 1 + 0.06 * Math.sin(3 * theta + island.p1) + 0.04 * Math.sin(5 * theta + island.p2);
}

/** Surface height of an island at local coordinates (lx, lz), relative to world. */
export function islandSurfaceY(island, lx, lz) {
  const rho = Math.min(Math.hypot(lx, lz) / island.radius, 1.15);
  const theta = Math.atan2(lz, lx);
  return (
    island.baseY -
    0.22 * rho * rho +
    0.035 * Math.sin(theta * 4 + island.phase) * Math.pow(Math.min(rho, 1), 3)
  );
}

/** Returns the highest walkable island surface under (x, z), or null. */
export function sampleGround(islands, x, z, margin = 0.42) {
  let best = null;
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    const dx = x - isl.cx;
    const dz = z - isl.cz;
    if (Math.abs(dz) > isl.radius * 1.15 + 1 || Math.abs(dx) > isl.radius * 1.15 + 1) continue;
    const dist = Math.hypot(dx, dz);
    const theta = Math.atan2(dz, dx);
    const limit = isl.radius * shapeFactor(theta, isl) - margin;
    if (dist > limit) continue;
    const y = islandSurfaceY(isl, dx, dz);
    if (!best || y > best.y) best = { island: isl, index: isl.index, y, rho: dist / isl.radius };
  }
  return best;
}

function buildIslandData() {
  const islands = [];
  const xOffset = 1.15 * Math.sin(0.6);
  for (let i = 0; i < ISLAND_COUNT; i++) {
    const endBlend = smoothstep(55, 64, i);
    let cx = 3.3 * Math.sin(i * 0.6) + 1.15 * Math.sin(i * 0.27 + 0.6) - xOffset;
    cx = lerp(cx, 0, endBlend);
    cx = clamp(cx, -4.1, 4.1);
    const cz = -i * SPACING;

    let radius = 5.75 + 0.82 * Math.sin(i * 0.83 + 0.4) + 0.3 * Math.sin(i * 0.37 + 1.2);
    if (i === 0) radius = 7.9;
    if (i === 1) radius = 6.8;
    if (i === 62) radius = 6.9;
    if (i === 63) radius = 7.6;
    if (i === 64) radius = 10.6;

    let baseY = 0.5 * Math.sin(i * 0.41 + 0.2) + 0.22 * Math.sin(i * 0.19 + 0.4);
    if (i === 0) baseY = 0;
    baseY = lerp(baseY, 0, endBlend);

    islands.push({
      index: i,
      cx,
      cz,
      radius,
      baseY,
      depth: radius * (1.3 + 0.2 * Math.sin(i * 1.31 + 0.5)),
      p1: i * 1.71 + 0.35,
      p2: i * 2.37 + 1.1,
      phase: i * 0.73 + 0.4,
      hazard: i >= 7 && i <= 58 && i % 3 === 1,
      distant: false,
    });
  }
  return islands;
}

// ————————————————————————————————————————————————————————————————
//  Island geometry
// ————————————————————————————————————————————————————————————————

const C = (hex) => new THREE.Color(hex);
const TOP_DEEP = C('#3e6a46');
const TOP_MID = C('#5c8f4f');
const TOP_LIGHT = C('#86b25a');
const TOP_EDGE = C('#6f8f4a');
const TOP_WARM = C('#b1c56b');
const ROCK_DARK = C('#544a48');
const ROCK_WARM = C('#95775e');
const ROCK_LIGHT = C('#c8ab87');
const ROCK_MOSS = C('#5f7a48');

function buildTopGeometry(isl, seg, rings, paletteSeed = 0) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];

  const pushVertex = (lx, lz, rho, theta, yOffset = 0) => {
    const lxWorld = isl.cx + lx;
    const lzWorld = isl.cz + lz;
    const y =
      isl.baseY -
      0.22 * rho * rho +
      0.035 * Math.sin(theta * 4 + isl.phase) * Math.pow(Math.min(rho, 1), 3) +
      yOffset;
    positions.push(lxWorld, y, lzWorld);
    uvs.push(lxWorld * 0.3 + paletteSeed * 3.1, lzWorld * 0.3);

    const t = clamp(
      0.48 +
        0.26 * Math.sin(lxWorld * 0.5 + isl.phase * 1.7) +
        0.2 * Math.sin(lzWorld * 0.62 - isl.phase) +
        0.24 * (rho - 0.5),
      0,
      1,
    );
    const col = TOP_DEEP.clone().lerp(TOP_MID, smoothstep(0.0, 0.5, t)).lerp(TOP_LIGHT, smoothstep(0.45, 1.0, t));
    const warmMask = smoothstep(0.55, 1.0, 0.5 + 0.5 * Math.sin(lxWorld * 0.31 + lzWorld * 0.27 + isl.phase));
    col.lerp(TOP_WARM, warmMask * 0.22);
    if (rho > 0.8) col.lerp(TOP_EDGE, ((rho - 0.8) / 0.2) * 0.5);
    colors.push(col.r, col.g, col.b);
  };

  // centre vertex
  pushVertex(0, 0, 0, 0);

  for (let r = 1; r <= rings; r++) {
    const rho = r / rings;
    for (let s = 0; s < seg; s++) {
      const theta = (s / seg) * TAU;
      const shape = shapeFactor(theta, isl);
      const localRadius = isl.radius * shape * rho;
      pushVertex(Math.cos(theta) * localRadius, Math.sin(theta) * localRadius, rho, theta);
    }
  }

  for (let s = 0; s < seg; s++) {
    const next = (s + 1) % seg;
    indices.push(0, 1 + next, 1 + s);
  }
  for (let r = 1; r < rings; r++) {
    const baseA = 1 + (r - 1) * seg;
    const baseB = 1 + r * seg;
    for (let s = 0; s < seg; s++) {
      const next = (s + 1) % seg;
      indices.push(baseA + s, baseA + next, baseB + s);
      indices.push(baseA + next, baseB + next, baseB + s);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return prepareForMerge(geo);
}

function buildRockGeometry(isl, seg, depthRings, paletteSeed = 0) {
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  const ringCount = depthRings - 1;

  for (let j = 0; j < ringCount; j++) {
    const t = j / (depthRings - 1);
    for (let s = 0; s < seg; s++) {
      const theta = (s / seg) * TAU;
      const shape = shapeFactor(theta, isl);
      const bulge =
        1 +
        0.11 * Math.sin(theta * 4 + t * 7.5 + isl.p1) * Math.sin(Math.PI * t * 0.92) +
        0.06 * Math.sin(t * 10 + isl.p2);
      const profile = Math.pow(1 - t, 0.62) * bulge;
      const radius = isl.radius * shape * 1.012 * profile;
      const lx = Math.cos(theta) * radius;
      const lz = Math.sin(theta) * radius;
      const y =
        isl.baseY -
        0.17 -
        isl.depth * Math.pow(t, 0.88) +
        isl.radius * 0.075 * Math.sin(theta * 3 + isl.p2 + t * 4) * Math.sin(Math.PI * t);
      positions.push(isl.cx + lx, y, isl.cz + lz);
      uvs.push((s / seg) * 5 + paletteSeed, t * 4.5);

      const band = 0.5 + 0.5 * Math.sin(y * 1.55 + 1.8 * Math.sin(theta * 2 + isl.p1) + t * 5.5);
      const col = ROCK_DARK.clone().lerp(ROCK_WARM, smoothstep(0.15, 0.75, band));
      col.lerp(ROCK_LIGHT, smoothstep(0.68, 1.0, band) * 0.72);
      const moss = smoothstep(0.16, 0.0, t) * (0.35 + 0.65 * Math.max(0, Math.sin(theta * 3 + isl.p1 * 2)));
      col.lerp(ROCK_MOSS, moss * 0.72);
      col.multiplyScalar(1 - 0.5 * Math.pow(t, 0.8));
      colors.push(col.r, col.g, col.b);
    }
  }

  const apexIndex = ringCount * seg;
  positions.push(
    isl.cx + Math.sin(isl.p1) * isl.radius * 0.07,
    isl.baseY - 0.17 - isl.depth * 1.02,
    isl.cz + Math.cos(isl.p2) * isl.radius * 0.07,
  );
  uvs.push(0.5, 1);
  const apexCol = ROCK_DARK.clone().multiplyScalar(0.5);
  colors.push(apexCol.r, apexCol.g, apexCol.b);

  for (let j = 0; j < ringCount - 1; j++) {
    const baseA = j * seg;
    const baseB = (j + 1) * seg;
    for (let s = 0; s < seg; s++) {
      const next = (s + 1) % seg;
      indices.push(baseA + s, baseA + next, baseB + s);
      indices.push(baseA + next, baseB + next, baseB + s);
    }
  }
  const lastBase = (ringCount - 1) * seg;
  for (let s = 0; s < seg; s++) {
    const next = (s + 1) % seg;
    indices.push(lastBase + s, lastBase + next, apexIndex);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return prepareForMerge(geo);
}

// ————————————————————————————————————————————————————————————————
//  Prop geometry
// ————————————————————————————————————————————————————————————————

function createGrassTuftGeometry() {
  const positions = [];
  const colors = [];
  const indices = [];
  const rand = mulberry32(4411);
  const baseColor = C('#2d5637');
  const tipColor = C('#a8ca6c');
  const BLADES = 5;

  for (let b = 0; b < BLADES; b++) {
    const angle = (b / BLADES) * TAU + rand() * 0.9;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const px = -dz;
    const pz = dx;
    const rootR = 0.05 + rand() * 0.1;
    const height = 0.34 + rand() * 0.33;
    const lean = 0.14 + rand() * 0.25;
    const width = 0.045 + rand() * 0.025;
    const shade = 0.82 + rand() * 0.25;
    const start = positions.length / 3;
    const SEGS = 3;
    for (let s = 0; s <= SEGS; s++) {
      const t = s / SEGS;
      const w = width * (1 - t * 0.9);
      const cx = dx * (rootR + lean * t * t);
      const cz = dz * (rootR + lean * t * t);
      const y = height * t;
      positions.push(cx + px * w, y, cz + pz * w, cx - px * w, y, cz - pz * w);
      const col = baseColor.clone().lerp(tipColor, smoothstep(0.05, 1, t)).multiplyScalar(shade);
      colors.push(col.r, col.g, col.b, col.r, col.g, col.b);
    }
    for (let s = 0; s < SEGS; s++) {
      const a = start + s * 2;
      const bnext = a + 2;
      indices.push(a, a + 1, bnext, a + 1, bnext + 1, bnext);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // Add dummy uv so it matches other merged-style attributes if ever needed.
  const uv = new Float32Array((positions.length / 3) * 2);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function createFlowerGeometries() {
  const petals = [];
  const PETALS = 5;
  for (let k = 0; k < PETALS; k++) {
    const a = (k / PETALS) * TAU;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const px = -dz;
    const pz = dx;
    const v = [];
    const add = (r, y, side) => v.push(dx * r + px * side, y, dz * r + pz * side);
    add(0.025, 0.18, 0.026);
    add(0.075, 0.2, 0.052);
    add(0.155, 0.175, 0.0);
    add(0.075, 0.2, -0.052);
    add(0.025, 0.18, -0.026);
    // inner-left-tip and inner-tip-right form a pointed petal.
    petals.push(v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8]);
    petals.push(v[0], v[1], v[2], v[6], v[7], v[8], v[9], v[10], v[11]);
  }
  const petalGeo = new THREE.BufferGeometry();
  petalGeo.setAttribute('position', new THREE.Float32BufferAttribute(petals, 3));
  petalGeo.computeVertexNormals();

  const stem = prepareForMerge(new THREE.CylinderGeometry(0.013, 0.018, 0.18, 4).translate(0, 0.09, 0), '#4d7640');
  const centre = prepareForMerge(new THREE.OctahedronGeometry(0.046, 0).scale(1, 0.72, 1).translate(0, 0.2, 0), '#ffd15c');
  const coreGeo = mergeGeometries([stem, centre], false);
  return { petalGeo, coreGeo };
}

function puffBlob(seed, radius, sx, sy, sz, x, y, z, color) {
  const geo = new THREE.SphereGeometry(1, 10, 7);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const f = 1 + 0.09 * Math.sin(px * 5.3 + seed) + 0.06 * Math.cos(py * 6.7 + pz * 4.1 + seed * 1.7);
    pos.setXYZ(i, px * f, py * f, pz * f);
  }
  geo.scale(radius * sx, radius * sy, radius * sz);
  geo.translate(x, y, z);
  geo.computeVertexNormals();
  return prepareForMerge(geo, color);
}

function createTreeGeometry(variant) {
  const parts = [];
  const trunkCols = ['#6b4c3c', '#75513f', '#5c473d'];
  const palettes = {
    oak: ['#45805c', '#579667', '#72ad70', '#93c47d', '#b3d48d'],
    blossom: ['#d97890', '#e890a3', '#f3a9b7', '#f9c4c9', '#ffd9d2'],
    wind: ['#3d7561', '#4e8f71', '#67a67c', '#84bd88', '#a5cf96'],
  };
  const colors = palettes[variant];
  const seed = variant === 'oak' ? 1.3 : variant === 'blossom' ? 4.7 : 8.2;

  const trunk = prepareForMerge(
    new THREE.CylinderGeometry(0.11, 0.25, 2.55, 7).translate(0, 1.275, 0),
    trunkCols[variant === 'blossom' ? 1 : variant === 'wind' ? 2 : 0],
  );
  parts.push(trunk);

  if (variant === 'oak') {
    parts.push(puffBlob(seed, 1.2, 1, 0.86, 1, 0, 3.05, 0, colors[1]));
    parts.push(puffBlob(seed + 1.2, 0.92, 1, 0.9, 0.96, -0.92, 2.72, 0.08, colors[0]));
    parts.push(puffBlob(seed + 2.1, 0.9, 1, 0.88, 1, 0.9, 2.8, -0.06, colors[2]));
    parts.push(puffBlob(seed + 3.4, 0.85, 1, 0.9, 0.95, 0.2, 3.72, 0.05, colors[3]));
    parts.push(puffBlob(seed + 4.6, 0.74, 1, 0.86, 1, 0.05, 2.78, 0.8, colors[2]));
  } else if (variant === 'blossom') {
    parts.push(puffBlob(seed, 1.08, 1, 0.86, 1, 0, 3.0, 0, colors[2]));
    parts.push(puffBlob(seed + 1.1, 0.82, 1, 0.9, 0.95, -0.8, 2.68, 0.1, colors[1]));
    parts.push(puffBlob(seed + 2.3, 0.8, 1, 0.9, 1, 0.82, 2.75, -0.08, colors[3]));
    parts.push(puffBlob(seed + 3.2, 0.72, 1, 0.9, 0.95, 0.12, 3.62, 0.04, colors[4]));
    parts.push(puffBlob(seed + 4.1, 0.6, 1, 0.86, 0.95, -0.1, 2.85, 0.62, colors[1]));
  } else {
    // Wind-bent crown leaning toward +X.
    parts.push(puffBlob(seed, 1.05, 1.15, 0.7, 0.9, 0.25, 3.0, 0, colors[1]));
    parts.push(puffBlob(seed + 1.4, 0.88, 1.2, 0.68, 0.86, 0.95, 3.4, 0.04, colors[2]));
    parts.push(puffBlob(seed + 2.6, 0.74, 1.15, 0.68, 0.86, -0.3, 3.58, 0.1, colors[0]));
    parts.push(puffBlob(seed + 3.5, 0.62, 1.15, 0.68, 0.82, 1.5, 3.86, 0.0, colors[3]));
    parts.push(puffBlob(seed + 4.4, 0.56, 1.1, 0.68, 0.82, 0.9, 4.22, 0.1, colors[4]));
  }
  return mergeGeometries(parts, false);
}

function createBushGeometry() {
  return mergeGeometries(
    [
      puffBlob(3.1, 0.62, 1.15, 0.8, 1.05, 0, 0.42, 0, '#4c8860'),
      puffBlob(5.4, 0.46, 1.1, 0.82, 1, -0.52, 0.34, 0.12, '#5e9b68'),
      puffBlob(7.7, 0.44, 1.1, 0.82, 1, 0.5, 0.34, -0.08, '#77ae72'),
    ],
    false,
  );
}

function createBoulderGeometry(seed) {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cA = C('#7c6f66');
  const cB = C('#b29a82');
  const cC = C('#6d7a5a');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const f = 1 + 0.17 * Math.sin(x * 4.1 + seed) + 0.13 * Math.cos(y * 5.3 + seed * 1.4) + 0.1 * Math.sin(z * 6.1 + seed);
    pos.setXYZ(i, x * f, y * f, z * f);
    const t = clamp(0.5 + 0.32 * Math.sin(x * 3 + seed) + 0.26 * Math.cos(y * 4 + z * 2.4), 0, 1);
    const col = cA.clone().lerp(cB, t);
    if (y > 0.3) col.lerp(cC, 0.25 * Math.min(1, y));
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return prepareForMerge(geo);
}

function createArchGeometry() {
  const parts = [];
  const stoneA = C('#b49a7b');
  const stoneB = C('#8e7b66');
  const mossCol = C('#6d8150');

  const torus = new THREE.TorusGeometry(2.75, 0.36, 8, 26, Math.PI);
  const pos = torus.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = clamp(0.5 + 0.35 * Math.sin(x * 1.7 + y * 1.1) + 0.2 * z, 0, 1);
    const col = stoneB.clone().lerp(stoneA, t);
    const moss = smoothstep(0.25, 1.4, y) * Math.max(0, Math.sin(x * 2.1 + y * 1.9)) * 0.45;
    col.lerp(mossCol, moss);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  torus.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  parts.push(prepareForMerge(torus));

  for (const side of [-1, 1]) {
    parts.push(
      prepareForMerge(new THREE.BoxGeometry(0.95, 0.42, 1.05).translate(side * 2.75, 0.21, 0), '#8e7b66'),
      prepareForMerge(new THREE.BoxGeometry(0.55, 0.32, 0.6).rotateZ(Math.PI / 4).translate(side * 2.75, 0.55, 0), '#b49a7b'),
    );
  }
  parts.push(
    prepareForMerge(new THREE.BoxGeometry(0.62, 0.62, 0.8).rotateZ(Math.PI / 4).translate(0, 3.13, 0), '#c2a681'),
  );
  return mergeGeometries(parts, false);
}

function createLanternPoleGeometry() {
  return mergeGeometries(
    [
      prepareForMerge(new THREE.CylinderGeometry(0.05, 0.085, 2.25, 7).translate(0, 1.125, 0), '#4d433f'),
      prepareForMerge(new THREE.CylinderGeometry(0.16, 0.21, 0.2, 8).translate(0, 0.1, 0), '#66564c'),
      prepareForMerge(new THREE.CylinderGeometry(0.13, 0.075, 0.14, 8).translate(0, 2.28, 0), '#7d6852'),
      prepareForMerge(new THREE.ConeGeometry(0.2, 0.22, 8).translate(0, 2.58, 0), '#5a4c45'),
    ],
    false,
  );
}

// ————————————————————————————————————————————————————————————————
//  World assembly
// ————————————————————————————————————————————————————————————————

export function createWorld(scene, quality) {
  const root = new THREE.Group();
  root.name = 'skyway-root';
  scene.add(root);
  const isLow = quality === 'low';
  const rand = mulberry32(20261221);
  const glowTex = createGlowTexture(128);
  const windUniform = { value: 0 };

  const islands = buildIslandData();
  const topGeos = [];
  const rockGeos = [];

  // Main islands: detailed geometry merged into two draw calls.
  for (const isl of islands) {
    topGeos.push(buildTopGeometry(isl, 38, 6, isl.index));
    rockGeos.push(buildRockGeometry(isl, 38, 11, isl.index));
  }

  // Distant decorative islands for depth and scale.
  const distantSpecs = [
    { x: -38, z: -42, y: 13, R: 12, depth: 22 },
    { x: 46, z: -86, y: 19, R: 16, depth: 30 },
    { x: -62, z: -148, y: 9, R: 18, depth: 32 },
    { x: 74, z: -206, y: 25, R: 21, depth: 38 },
    { x: -52, z: -284, y: 17, R: 15, depth: 28 },
    { x: 54, z: -358, y: 11, R: 17, depth: 30 },
    { x: -84, z: -438, y: 28, R: 23, depth: 42 },
    { x: 88, z: -518, y: 20, R: 20, depth: 36 },
    { x: -44, z: -606, y: 24, R: 15, depth: 28 },
    { x: -118, z: -250, y: -6, R: 28, depth: 52 },
    { x: 128, z: -420, y: -2, R: 30, depth: 56 },
    { x: 58, z: -905, y: 9, R: 24, depth: 40 },
    { x: -70, z: -930, y: 16, R: 20, depth: 34 },
  ];
  const distantIslands = distantSpecs.map((spec, k) => ({
    index: 100 + k,
    cx: spec.x,
    cz: spec.z,
    radius: spec.R,
    baseY: spec.y,
    depth: spec.depth,
    p1: k * 1.93 + 0.7,
    p2: k * 2.61 + 2.2,
    phase: k * 1.37,
    distant: true,
  }));
  for (const isl of distantIslands) {
    topGeos.push(buildTopGeometry(isl, 22, 4, isl.index));
    rockGeos.push(buildRockGeometry(isl, 22, 8, isl.index));
  }

  const grassBump = createNoiseTexture(256, 11, 1.0);
  const rockBump = createNoiseTexture(256, 29, 1.25);
  rockBump.repeat.set(1, 1);

  const grassMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0,
    bumpMap: grassBump,
    bumpScale: 0.55,
    envMapIntensity: 0.35,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.93,
    metalness: 0,
    bumpMap: rockBump,
    bumpScale: 1.2,
    envMapIntensity: 0.28,
  });

  const topMesh = new THREE.Mesh(mergeGeometries(topGeos, false), grassMat);
  topMesh.receiveShadow = true;
  topMesh.name = 'IslandTops';
  root.add(topMesh);

  const rockMesh = new THREE.Mesh(mergeGeometries(rockGeos, false), rockMat);
  rockMesh.receiveShadow = true;
  rockMesh.name = 'IslandCliffs';
  root.add(rockMesh);
  topGeos.forEach((g) => g.dispose());
  rockGeos.forEach((g) => g.dispose());

  // ——— Shared prop materials ———
  const foliageMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0,
    envMapIntensity: 0.32,
  });
  const propRockMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.25,
  });
  const archMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
    bumpMap: rockBump,
    bumpScale: 0.7,
    envMapIntensity: 0.3,
  });
  const ironMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.4 });

  const grassMatWind = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.25,
  });
  grassMatWind.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.vertexShader = `uniform float uTime;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      /* glsl */ `
        #include <begin_vertex>
        float windPhase = uTime * 1.75 + instanceMatrix[3].x * 0.34 + instanceMatrix[3].z * 0.27;
        float bendAmt = position.y * position.y;
        transformed.x += sin(windPhase + position.x * 2.2) * bendAmt * 0.24;
        transformed.z += cos(windPhase * 0.81 + position.z * 1.7) * bendAmt * 0.14;
      `,
    );
  };
  grassMatWind.customProgramCacheKey = () => 'cloud-grass-wind';

  function makeInstanced(geometry, material, placements, { castShadow = true, receiveShadow = true } = {}) {
    if (!placements.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    placements.forEach((pl, i) => {
      p.set(pl.x, pl.y, pl.z);
      e.set(pl.rx || 0, pl.rot || 0, pl.rz || 0);
      q.setFromEuler(e);
      if (typeof pl.scale === 'number') s.setScalar(pl.scale);
      else s.set(pl.scale?.[0] ?? 1, pl.scale?.[1] ?? 1, pl.scale?.[2] ?? 1);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      if (pl.color) mesh.setColorAt(i, pl.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.computeBoundingSphere();
    root.add(mesh);
    return mesh;
  }

  // Helper: random valid local point on an island.
  function randomLocal(isl, rhoMin = 0.2, rhoMax = 0.88, absXMin = 0) {
    for (let attempt = 0; attempt < 16; attempt++) {
      const theta = rand() * TAU;
      const rho = lerp(rhoMin, rhoMax, Math.sqrt(rand()));
      const r = isl.radius * shapeFactor(theta, isl) * rho;
      const lx = Math.cos(theta) * r;
      const lz = Math.sin(theta) * r;
      if (Math.abs(lx) < absXMin) continue;
      const y = isl.baseY - 0.22 * rho * rho + 0.035 * Math.sin(theta * 4 + isl.phase) * rho * rho * rho;
      return { theta, rho, lx, lz, y };
    }
    return null;
  }

  // ——— Trees ———
  const treePlacements = [[], [], []];
  for (const isl of islands) {
    let count;
    if (isl.index === 0) count = 4;
    else if (isl.index === 64) count = 3;
    else if (isLow) count = 1 + (rand() < 0.35 ? 1 : 0);
    else count = 2 + (rand() < 0.5 ? 1 : 0) + (isl.radius > 6.4 ? 1 : 0);
    let placed = 0;
    for (let attempt = 0; attempt < 50 && placed < count; attempt++) {
      const theta = rand() * TAU;
      const rho = lerp(isl.index >= 62 ? 0.74 : 0.58, 0.86, rand());
      const r = isl.radius * shapeFactor(theta, isl) * rho;
      const lx = Math.cos(theta) * r;
      const lz = Math.sin(theta) * r;
      const minAbsX = isl.index >= 62 ? 4.6 : 2.75;
      if (Math.abs(lx) < minAbsX) continue;
      const y = isl.baseY - 0.22 * rho * rho + 0.035 * Math.sin(theta * 4 + isl.phase) * rho * rho * rho;
      const pick = rand();
      const variant = pick < 0.44 ? 0 : pick < 0.68 ? 1 : 2;
      const tint = new THREE.Color().setRGB(
        lerp(0.9, 1.02, rand()),
        lerp(0.92, 1.04, rand()),
        lerp(0.86, 1.0, rand()),
      );
      treePlacements[variant].push({
        x: isl.cx + lx,
        y: y - 0.08,
        z: isl.cz + lz,
        rot: rand() * TAU,
        scale: lerp(0.82, 1.2, rand()) * (isl.index === 0 ? 1.05 : 1),
        color: tint,
      });
      placed++;
    }
  }
  for (const isl of distantIslands) {
    for (let k = 0; k < 2; k++) {
      const theta = rand() * TAU;
      const rho = lerp(0.25, 0.65, rand());
      const r = isl.radius * shapeFactor(theta, isl) * rho;
      const variant = Math.floor(rand() * 3);
      treePlacements[variant].push({
        x: isl.cx + Math.cos(theta) * r,
        y: isl.baseY - 0.22 * rho * rho - 0.2,
        z: isl.cz + Math.sin(theta) * r,
        rot: rand() * TAU,
        scale: lerp(1.4, 2.3, rand()),
        color: new THREE.Color(1, 1, 1),
      });
    }
  }
  const treeGeos = [createTreeGeometry('oak'), createTreeGeometry('blossom'), createTreeGeometry('wind')];
  treeGeos.forEach((geo, i) => makeInstanced(geo, foliageMat, treePlacements[i]));

  // ——— Bushes ———
  const bushPlacements = [];
  for (const isl of islands) {
    const count = isLow ? 1 : 2 + Math.floor(rand() * 2);
    for (let k = 0; k < count; k++) {
      const p = randomLocal(isl, 0.42, 0.86, 1.9);
      if (!p) continue;
      bushPlacements.push({
        x: isl.cx + p.lx,
        y: p.y - 0.04,
        z: isl.cz + p.lz,
        rot: rand() * TAU,
        scale: lerp(0.62, 1.08, rand()),
        color: new THREE.Color().setRGB(lerp(0.88, 1.02, rand()), lerp(0.93, 1.04, rand()), lerp(0.86, 0.98, rand())),
      });
    }
  }
  makeInstanced(createBushGeometry(), foliageMat, bushPlacements);

  // ——— Boulders & pebbles ———
  const boulderPlacements = [[], [], []];
  for (const isl of islands) {
    const count = isLow ? 2 : 3 + Math.floor(rand() * 3);
    for (let k = 0; k < count; k++) {
      const large = rand() < 0.35;
      const p = randomLocal(isl, large ? 0.58 : 0.2, 0.9, large ? 2.0 : 0.9);
      if (!p) continue;
      // Keep the landing / take-off corridor uncluttered.
      if (Math.abs(p.lx) < 1.25 && p.rho < 0.85 && large) continue;
      const variant = Math.floor(rand() * 3);
      const s = large ? lerp(0.38, 0.75, rand()) : lerp(0.1, 0.24, rand());
      boulderPlacements[variant].push({
        x: isl.cx + p.lx,
        y: p.y + s * 0.28,
        z: isl.cz + p.lz,
        rot: rand() * TAU,
        rx: (rand() - 0.5) * 0.4,
        scale: [s * lerp(0.8, 1.3, rand()), s * lerp(0.6, 0.95, rand()), s * lerp(0.8, 1.25, rand())],
        color: new THREE.Color().setRGB(lerp(0.9, 1.05, rand()), lerp(0.9, 1.05, rand()), lerp(0.88, 1.02, rand())),
      });
    }
  }
  [0.7, 3.4, 6.9].forEach((seed, i) => makeInstanced(createBoulderGeometry(seed), propRockMat, boulderPlacements[i]));

  // ——— Grass tufts (GPU wind, one draw call) ———
  const grassPlacements = [];
  for (const isl of islands) {
    const count = Math.round((isLow ? 24 : 48) * (isl.index >= 60 ? 1.1 : 1));
    for (let k = 0; k < count; k++) {
      const theta = rand() * TAU;
      const rho = Math.sqrt(rand()) * 0.9;
      const r = isl.radius * shapeFactor(theta, isl) * rho;
      const lx = Math.cos(theta) * r;
      const lz = Math.sin(theta) * r;
      const y = isl.baseY - 0.22 * rho * rho + 0.035 * Math.sin(theta * 4 + isl.phase) * rho * rho * rho;
      grassPlacements.push({
        x: isl.cx + lx,
        y: y - 0.015,
        z: isl.cz + lz,
        rot: rand() * TAU,
        scale: lerp(0.8, 1.45, rand()),
        color: new THREE.Color().setRGB(lerp(0.84, 1.06, rand()), lerp(0.9, 1.06, rand()), lerp(0.78, 0.98, rand())),
      });
    }
  }
  makeInstanced(createGrassTuftGeometry(), grassMatWind, grassPlacements, { castShadow: false, receiveShadow: true });

  // ——— Wildflowers ———
  const { petalGeo, coreGeo } = createFlowerGeometries();
  const flowerPetalMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.78,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const flowerCoreMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const flowerPalette = ['#fff7e8', '#ffe2e8', '#ffd2dc', '#fff0b5', '#e6dcff', '#ffffff', '#ffd8c2'];
  const flowerPlacements = [];
  for (const isl of islands) {
    const count = isLow ? 8 : 16;
    for (let k = 0; k < count; k++) {
      const p = randomLocal(isl, 0.12, 0.9, 0.0);
      if (!p) continue;
      flowerPlacements.push({
        x: isl.cx + p.lx,
        y: p.y + 0.01,
        z: isl.cz + p.lz,
        rot: rand() * TAU,
        scale: lerp(0.95, 1.55, rand()),
        color: new THREE.Color(flowerPalette[Math.floor(rand() * flowerPalette.length)]),
      });
    }
  }
  makeInstanced(petalGeo, flowerPetalMat, flowerPlacements, { castShadow: false, receiveShadow: true });
  makeInstanced(coreGeo, flowerCoreMat, flowerPlacements, { castShadow: false, receiveShadow: true });

  // ——— Stone arches along the skyway ———
  const archPlacements = [];
  for (const isl of islands) {
    const isStart = isl.index === 0;
    const periodic = isl.index > 0 && isl.index < 60 && isl.index % 7 === 0;
    if (!isStart && !periodic) continue;
    if (isStart) {
      archPlacements.push({
        x: isl.cx,
        y: isl.baseY - 0.08,
        z: isl.cz - 3.9,
        rot: 0,
        scale: 1.12,
        color: new THREE.Color(1, 1, 1),
      });
    } else {
      const prev = islands[Math.max(0, isl.index - 1)];
      const next = islands[Math.min(ISLAND_COUNT - 1, isl.index + 1)];
      const tx = next.cx - prev.cx;
      const tz = next.cz - prev.cz;
      archPlacements.push({
        x: isl.cx,
        y: isl.baseY - 0.14,
        z: isl.cz + 0.4,
        rot: Math.atan2(tx, tz),
        scale: 0.94,
        color: new THREE.Color().setRGB(lerp(0.92, 1.03, rand()), lerp(0.92, 1.03, rand()), lerp(0.9, 1.0, rand())),
      });
    }
  }
  makeInstanced(createArchGeometry(), archMat, archPlacements);

  // ——— Lantern posts + additive halo points ———
  const lanternPlacements = [];
  const haloPositions = [];
  const haloColors = [];
  const warmHalo = new THREE.Color('#ffb45c');
  for (const isl of islands) {
    const spots = [];
    if (isl.index === 0) {
      spots.push([-3.9, -1.9], [3.9, -1.9]);
    } else if (isl.index > 0 && isl.index < 64 && isl.index % 3 === 0) {
      const side = (isl.index / 3) % 2 === 0 ? 1 : -1;
      spots.push([side * isl.radius * 0.54, lerp(-1.0, 1.2, rand())]);
    }
    for (const [lx, lz] of spots) {
      const boundary = isl.radius * shapeFactor(Math.atan2(lz, lx), isl) - 0.9;
      if (Math.hypot(lx, lz) > boundary) continue;
      const y = islandSurfaceY(isl, lx, lz);
      lanternPlacements.push({
        x: isl.cx + lx,
        y: y - 0.05,
        z: isl.cz + lz,
        rot: 0,
        scale: 1,
      });
      haloPositions.push(isl.cx + lx, y + 2.42, isl.cz + lz);
      haloColors.push(warmHalo.r, warmHalo.g, warmHalo.b);
    }
  }
  makeInstanced(createLanternPoleGeometry(), ironMat, lanternPlacements);
  const orbMat = new THREE.MeshStandardMaterial({
    color: '#ffe3a1',
    emissive: '#ffab42',
    emissiveIntensity: 3.1,
    roughness: 0.3,
  });
  const orbPlacements = lanternPlacements.map((p) => ({ x: p.x, y: p.y + 2.47, z: p.z, rot: 0, scale: 1 }));
  makeInstanced(new THREE.SphereGeometry(0.17, 12, 10), orbMat, orbPlacements, { castShadow: false, receiveShadow: false });

  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(haloPositions, 3));
  haloGeo.setAttribute('color', new THREE.Float32BufferAttribute(haloColors, 3));
  const haloMat = new THREE.PointsMaterial({
    map: glowTex,
    size: 2.5,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const lanternHalos = new THREE.Points(haloGeo, haloMat);
  lanternHalos.renderOrder = 3;
  root.add(lanternHalos);

  // ————————————————————————————————————————————————————————————
  //  Sun motes (collectibles)
  // ————————————————————————————————————————————————————————————
  const motes = [];
  const leafWarm = C('#ffb347');
  const leafElevated = C('#ffcf5c');

  const addMote = (isl, lx, lz, hover, elevated = false) => {
    const y = islandSurfaceY(isl, lx, lz) + hover;
    motes.push({
      island: isl,
      lx,
      lz,
      x: isl.cx + lx,
      z: isl.cz + lz,
      baseY: y,
      phase: motes.length * 1.71 + isl.index * 0.9,
      elevated,
      collected: false,
    });
  };

  for (const isl of islands) {
    if (isl.index === 64) {
      const localGateZ = GATE_Z - isl.cz;
      const finalSpots = [
        [0, localGateZ + 2.4, 1.1],
        [-1.25, localGateZ + 1.2, 1.1],
        [1.25, localGateZ + 1.2, 1.1],
        [0, localGateZ - 0.5, 1.1],
        [0, localGateZ - 2.4, 1.15],
      ];
      for (const [x, z, h] of finalSpots) addMote(isl, x, z, h);
    } else if (isl.hazard) {
      addMote(isl, -2.15, 2.0, 1.08);
      addMote(isl, 2.15, -2.0, 1.08);
    } else {
      const elevated = isl.index % 3 === 2 && isl.index > 1;
      // On the starting island the motes sit a little further along the path
      // so none of them is picked up for free the instant a run begins.
      const shift = isl.index === 0 ? -1.25 : 0;
      addMote(isl, -1.12, 2.25 + shift, 1.06);
      addMote(isl, 0.02, 0.1 + shift, elevated ? 2.62 : 1.12, elevated);
      addMote(isl, 1.1, -2.05 + shift, 1.06);
    }
  }
  const totalMotes = motes.length;

  const moteCoreGeo = prepareForMerge(
    new THREE.OctahedronGeometry(0.28, 0).scale(0.78, 1.22, 0.78),
    '#ffffff',
  );
  // drop color attribute so material colour drives the crystal
  moteCoreGeo.deleteAttribute('color');
  const moteCoreMat = new THREE.MeshStandardMaterial({
    color: '#ffd675',
    emissive: '#ffab2e',
    emissiveIntensity: 3.4,
    roughness: 0.22,
    metalness: 0.15,
    envMapIntensity: 0.8,
  });
  const moteCore = new THREE.InstancedMesh(moteCoreGeo, moteCoreMat, totalMotes);
  moteCore.frustumCulled = false;
  moteCore.renderOrder = 1;
  root.add(moteCore);

  const moteHaloPositions = new Float32Array(totalMotes * 3);
  const moteHaloColors = new Float32Array(totalMotes * 3);
  for (let i = 0; i < totalMotes; i++) {
    const m = motes[i];
    moteHaloPositions[i * 3] = m.x;
    moteHaloPositions[i * 3 + 1] = m.baseY;
    moteHaloPositions[i * 3 + 2] = m.z;
    const col = m.elevated ? leafElevated : leafWarm;
    moteHaloColors[i * 3] = col.r;
    moteHaloColors[i * 3 + 1] = col.g;
    moteHaloColors[i * 3 + 2] = col.b;
  }
  const moteHaloGeo = new THREE.BufferGeometry();
  moteHaloGeo.setAttribute('position', new THREE.BufferAttribute(moteHaloPositions, 3));
  moteHaloGeo.setAttribute('color', new THREE.BufferAttribute(moteHaloColors, 3));
  const moteHaloMat = new THREE.PointsMaterial({
    map: glowTex,
    size: 2.05,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const moteHalos = new THREE.Points(moteHaloGeo, moteHaloMat);
  moteHalos.frustumCulled = false;
  moteHalos.renderOrder = 4;
  root.add(moteHalos);

  // ——— Sparkle burst pool ———
  const MAX_PARTICLES = 140;
  const particlePos = new Float32Array(MAX_PARTICLES * 3).fill(-9999);
  const particleCol = new Float32Array(MAX_PARTICLES * 3);
  const particleVel = new Float32Array(MAX_PARTICLES * 3);
  const particleLife = new Float32Array(MAX_PARTICLES);
  const particleMaxLife = new Float32Array(MAX_PARTICLES);
  const particleBase = new Float32Array(MAX_PARTICLES * 3);
  let particleCursor = 0;
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePos, 3));
  particleGeo.setAttribute('color', new THREE.BufferAttribute(particleCol, 3));
  const particleMat = new THREE.PointsMaterial({
    map: glowTex,
    size: 0.42,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const sparkles = new THREE.Points(particleGeo, particleMat);
  sparkles.frustumCulled = false;
  sparkles.renderOrder = 6;
  root.add(sparkles);

  function burst(position, colorA = '#ffd36a', colorB = '#fff6dc', count = 16, speed = 2.8) {
    const ca = new THREE.Color(colorA);
    const cb = new THREE.Color(colorB);
    for (let k = 0; k < count; k++) {
      const i = particleCursor;
      particleCursor = (particleCursor + 1) % MAX_PARTICLES;
      const ux = rand() * 2 - 1;
      const uy = rand() * 2 - 1;
      const uz = rand() * 2 - 1;
      const len = Math.hypot(ux, uy, uz) || 1;
      const sp = speed * (0.35 + rand() * 0.75);
      particlePos[i * 3] = position.x + (ux / len) * 0.18;
      particlePos[i * 3 + 1] = position.y + (uy / len) * 0.18;
      particlePos[i * 3 + 2] = position.z + (uz / len) * 0.18;
      particleVel[i * 3] = (ux / len) * sp;
      particleVel[i * 3 + 1] = (uy / len) * sp + 1.4;
      particleVel[i * 3 + 2] = (uz / len) * sp;
      const life = 0.45 + rand() * 0.45;
      particleLife[i] = life;
      particleMaxLife[i] = life;
      const c = ca.clone().lerp(cb, rand());
      particleBase[i * 3] = c.r;
      particleBase[i * 3 + 1] = c.g;
      particleBase[i * 3 + 2] = c.b;
    }
  }

  // ————————————————————————————————————————————————————————————
  //  Storm wisps (hovering hazards on hazard islands)
  // ————————————————————————————————————————————————————————————
  const hazards = [];
  for (const isl of islands) {
    if (!isl.hazard) continue;
    hazards.push({
      island: isl,
      orbitRadius: 1.55,
      speed: 0.72 + rand() * 0.32,
      dir: rand() < 0.5 ? 1 : -1,
      phase: rand() * TAU,
      current: new THREE.Vector3(isl.cx, isl.baseY + 1.45, isl.cz),
      yaw: 0,
    });
  }

  const wispParts = [];
  const wispCols = ['#2c2444', '#3b2d5b', '#4a3670', '#342a52'];
  const wispBlobs = [
    [0, 0, 0, 0.56, 1, 0.9, 1.05],
    [-0.42, -0.07, 0.03, 0.38, 1, 0.85, 1],
    [0.43, -0.04, 0.02, 0.4, 1, 0.86, 1],
    [0.14, 0.36, 0.06, 0.35, 1, 0.85, 1],
    [-0.12, 0.24, 0.26, 0.4, 1, 0.82, 1],
  ];
  wispBlobs.forEach((b, idx) => {
    wispParts.push(puffBlob(11 + idx * 2.3, b[3], b[4], b[5], b[6], b[0], b[1], b[2], wispCols[idx % wispCols.length]));
  });
  const wispGeo = mergeGeometries(wispParts, false);
  const wispMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
    emissive: '#1a1030',
    emissiveIntensity: 0.5,
  });
  const wispMesh = new THREE.InstancedMesh(wispGeo, wispMat, hazards.length);
  wispMesh.castShadow = true;
  wispMesh.frustumCulled = false;
  root.add(wispMesh);

  const wispEyesPositions = new Float32Array(hazards.length * 2 * 3);
  const wispAuraPositions = new Float32Array(hazards.length * 3);
  const wispEyesGeo = new THREE.BufferGeometry();
  wispEyesGeo.setAttribute('position', new THREE.BufferAttribute(wispEyesPositions, 3));
  const wispAuraGeo = new THREE.BufferGeometry();
  wispAuraGeo.setAttribute('position', new THREE.BufferAttribute(wispAuraPositions, 3));
  const wispEyesMat = new THREE.PointsMaterial({
    map: glowTex,
    color: '#ff6ad9',
    size: 0.72,
    sizeAttenuation: true,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const wispAuraMat = new THREE.PointsMaterial({
    map: glowTex,
    color: '#7a45e8',
    size: 3.4,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const wispEyes = new THREE.Points(wispEyesGeo, wispEyesMat);
  const wispAura = new THREE.Points(wispAuraGeo, wispAuraMat);
  wispEyes.frustumCulled = false;
  wispAura.frustumCulled = false;
  wispEyes.renderOrder = 5;
  wispAura.renderOrder = 4;
  root.add(wispEyes);
  root.add(wispAura);

  // ————————————————————————————————————————————————————————————
  //  Finish gate: carved pillars, golden portal ring and light halo
  // ————————————————————————————————————————————————————————————
  const finalIsland = islands[ISLAND_COUNT - 1];
  const gateLocalZ = GATE_Z - finalIsland.cz;
  const gateGroundL = islandSurfaceY(finalIsland, -3.3, gateLocalZ);
  const gateGroundR = islandSurfaceY(finalIsland, 3.3, gateLocalZ);
  const gateGround = islandSurfaceY(finalIsland, 0, gateLocalZ);
  const gateGroup = new THREE.Group();
  gateGroup.position.set(finalIsland.cx, 0, GATE_Z);
  root.add(gateGroup);

  const gateStoneParts = [];
  for (const side of [-1, 1]) {
    const gy = side < 0 ? gateGroundL : gateGroundR;
    const sx = side * 3.3;
    gateStoneParts.push(
      prepareForMerge(new THREE.BoxGeometry(1.7, 1.0, 1.7).translate(sx, gy + 0.5, 0), '#8c7965'),
      prepareForMerge(new THREE.BoxGeometry(1.05, 4.1, 1.05).translate(sx, gy + 2.95, 0), '#b19879'),
      prepareForMerge(new THREE.BoxGeometry(1.05, 0.7, 1.05).translate(sx, gy + 1.9, 0), '#a3896c'),
      prepareForMerge(new THREE.BoxGeometry(1.45, 0.5, 1.45).translate(sx, gy + 5.2, 0), '#c4a983'),
    );
  }
  const gateArch = new THREE.TorusGeometry(3.3, 0.42, 9, 36, Math.PI);
  const archPos = gateArch.attributes.position;
  const archCols = new Float32Array(archPos.count * 3);
  for (let i = 0; i < archPos.count; i++) {
    const x = archPos.getX(i);
    const y = archPos.getY(i);
    const t = clamp(0.5 + 0.3 * Math.sin(x * 1.4 + y * 1.2) + 0.2 * archPos.getZ(i), 0, 1);
    const col = C('#a48a6d').lerp(C('#d0b48c'), t);
    col.lerp(ROCK_MOSS, smoothstep(1.4, 3.2, y) * Math.max(0, Math.sin(x * 1.7 + 0.6)) * 0.35);
    archCols[i * 3] = col.r;
    archCols[i * 3 + 1] = col.g;
    archCols[i * 3 + 2] = col.b;
  }
  gateArch.setAttribute('color', new THREE.BufferAttribute(archCols, 3));
  gateStoneParts.push(prepareForMerge(gateArch).translate(0, gateGround + 5.45, 0));
  const gateStoneGeo = mergeGeometries(gateStoneParts, false);
  const gateStone = new THREE.Mesh(gateStoneGeo, archMat);
  gateStone.castShadow = true;
  gateStone.receiveShadow = true;
  gateGroup.add(gateStone);

  // Warm metal inlays
  const goldParts = [];
  for (const side of [-1, 1]) {
    const gy = side < 0 ? gateGroundL : gateGroundR;
    const sx = side * 3.3;
    goldParts.push(
      prepareForMerge(new THREE.BoxGeometry(1.12, 0.14, 1.12).translate(sx, gy + 2.55, 0), '#ffffff'),
      prepareForMerge(new THREE.BoxGeometry(1.12, 0.14, 1.12).translate(sx, gy + 4.0, 0), '#ffffff'),
    );
  }
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#ffd285',
    emissive: '#ff9f2f',
    emissiveIntensity: 1.8,
    roughness: 0.32,
    metalness: 0.35,
  });
  const goldInlays = new THREE.Mesh(mergeGeometries(goldParts, false), goldMat);
  gateGroup.add(goldInlays);

  // Portal ring
  const portY = gateGround + 3.05;
  const portalGroup = new THREE.Group();
  portalGroup.position.set(0, portY, 0);
  gateGroup.add(portalGroup);
  const ringMat = new THREE.MeshStandardMaterial({
    color: '#ffe2a4',
    emissive: '#ffb13d',
    emissiveIntensity: 2.6,
    roughness: 0.25,
    metalness: 0.3,
  });
  const portalRing = new THREE.Mesh(new THREE.TorusGeometry(2.48, 0.105, 10, 72), ringMat);
  portalGroup.add(portalRing);

  const portalMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float d = length(p) * 2.0;
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);
        float swirl = 0.5 + 0.5 * sin(ang * 5.0 + d * 10.0 - uTime * 2.4 + sin(ang * 3.0 + uTime * 0.7) * 1.3);
        float spiral = 0.5 + 0.5 * sin(ang * 8.0 - d * 16.0 + uTime * 1.6);
        float core = smoothstep(1.0, 0.0, d);
        float glow = core * (0.25 + 0.5 * swirl + 0.25 * spiral * (1.0 - d));
        float rim = smoothstep(0.78, 0.98, d) * smoothstep(1.0, 0.94, d) * 1.4;
        vec3 col = mix(vec3(1.0, 0.44, 0.12), vec3(1.0, 0.78, 0.46), swirl) * (glow * 0.74 + rim);
        gl_FragColor = vec4(col, clamp(glow * 0.86 + rim * 0.5, 0.0, 1.0));
      }
    `,
  });
  const portalDisc = new THREE.Mesh(new THREE.CircleGeometry(2.42, 56), portalMat);
  portalDisc.renderOrder = 3;
  portalGroup.add(portalDisc);

  const gateHaloMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: '#ffc36e',
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const gateHalo = new THREE.Sprite(gateHaloMat);
  gateHalo.scale.setScalar(8.6);
  gateHalo.position.set(0, portY, 0.3);
  gateGroup.add(gateHalo);

  // Brazier flames at the foot of each pillar
  const flameMat = new THREE.MeshStandardMaterial({
    color: '#ffe0a0',
    emissive: '#ff9b32',
    emissiveIntensity: 3.2,
    roughness: 0.4,
  });
  for (const side of [-1, 1]) {
    const gy = side < 0 ? gateGroundL : gateGroundR;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.2, 0.34, 10), ironMat);
    bowl.material = new THREE.MeshStandardMaterial({ color: '#5b4f47', roughness: 0.6, metalness: 0.35 });
    bowl.position.set(side * 2.0, gy + 0.75, 0.3);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.65, 8), bowl.material);
    stem.position.set(side * 2.0, gy + 0.33, 0.3);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.55, 8), flameMat);
    flame.position.set(side * 2.0, gy + 1.15, 0.3);
    gateGroup.add(bowl, stem, flame);
  }

  // ————————————————————————————————————————————————————————————
  //  Runtime helpers
  // ————————————————————————————————————————————————————————————
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  const _v = new THREE.Vector3();
  const _yAxis = new THREE.Vector3(0, 1, 0);

  function updateMotes(elapsed) {
    for (let i = 0; i < totalMotes; i++) {
      const m = motes[i];
      if (m.collected) {
        _m.makeScale(0, 0, 0);
        moteCore.setMatrixAt(i, _m);
        continue;
      }
      const bob = Math.sin(elapsed * 2.1 + m.phase) * (m.elevated ? 0.1 : 0.12);
      const y = m.baseY + bob;
      _p.set(m.x, y, m.z);
      _e.set(0.35, elapsed * 1.25 + m.phase, 0.18);
      _q.setFromEuler(_e);
      const sc = 1 + Math.sin(elapsed * 3.0 + m.phase) * 0.07;
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      moteCore.setMatrixAt(i, _m);
      moteHaloPositions[i * 3 + 1] = y;
    }
    moteCore.instanceMatrix.needsUpdate = true;
    moteHaloGeo.attributes.position.needsUpdate = true;
  }

  function collectMote(index) {
    const m = motes[index];
    if (!m || m.collected) return false;
    m.collected = true;
    const col = moteHaloGeo.attributes.color;
    col.setXYZ(index, 0, 0, 0);
    col.needsUpdate = true;
    _m.makeScale(0, 0, 0);
    moteCore.setMatrixAt(index, _m);
    moteCore.instanceMatrix.needsUpdate = true;
    burst(new THREE.Vector3(m.x, m.baseY + 0.05, m.z), m.elevated ? '#ffdf86' : '#ffc55c', '#fff7e2', 16, 2.9);
    return true;
  }

  function resetMotes() {
    const col = moteHaloGeo.attributes.color;
    for (let i = 0; i < totalMotes; i++) {
      const m = motes[i];
      m.collected = false;
      const c = m.elevated ? leafElevated : leafWarm;
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    updateMotes(0);
  }

  function updateHazards(elapsed, playerPos, dt) {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      const ang = h.phase + elapsed * h.speed * h.dir;
      const lx = Math.cos(ang) * h.orbitRadius;
      const lz = Math.sin(ang) * h.orbitRadius;
      const isl = h.island;
      const groundY = islandSurfaceY(isl, lx, lz);
      const y = groundY + 1.42 + Math.sin(elapsed * 2.4 + h.phase * 1.3) * 0.16;
      h.current.set(isl.cx + lx, y, isl.cz + lz);

      const dx = playerPos.x - h.current.x;
      const dz = playerPos.z - h.current.z;
      const faceYaw = Math.atan2(-dx, -dz);
      // smooth turn towards the runner
      let diff = ((faceYaw - h.yaw + Math.PI) % TAU) - Math.PI;
      if (diff < -Math.PI) diff += TAU;
      h.yaw += diff * Math.min(1, dt * 4);

      _p.copy(h.current);
      _e.set(0, h.yaw, 0);
      _q.setFromEuler(_e);
      const pulse = 1 + Math.sin(elapsed * 3.1 + h.phase) * 0.045;
      _s.set(pulse, 1 + Math.sin(elapsed * 2.3 + h.phase) * 0.035, pulse);
      _m.compose(_p, _q, _s);
      wispMesh.setMatrixAt(i, _m);

      // Eyes sit on the front (-Z local) of the wisp and glow additively.
      _v.set(-0.2, 0.09, -0.52).applyAxisAngle(_yAxis, h.yaw).add(h.current);
      wispEyesPositions[i * 6] = _v.x;
      wispEyesPositions[i * 6 + 1] = _v.y;
      wispEyesPositions[i * 6 + 2] = _v.z;
      _v.set(0.2, 0.09, -0.52).applyAxisAngle(_yAxis, h.yaw).add(h.current);
      wispEyesPositions[i * 6 + 3] = _v.x;
      wispEyesPositions[i * 6 + 4] = _v.y;
      wispEyesPositions[i * 6 + 5] = _v.z;

      wispAuraPositions[i * 3] = h.current.x;
      wispAuraPositions[i * 3 + 1] = h.current.y;
      wispAuraPositions[i * 3 + 2] = h.current.z;
    }
    wispMesh.instanceMatrix.needsUpdate = true;
    wispEyesGeo.attributes.position.needsUpdate = true;
    wispAuraGeo.attributes.position.needsUpdate = true;
  }

  function updateParticles(dt) {
    let any = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (particleLife[i] <= 0) continue;
      any = true;
      particleLife[i] -= dt;
      if (particleLife[i] <= 0) {
        particlePos[i * 3 + 1] = -9999;
        particleCol[i * 3] = particleCol[i * 3 + 1] = particleCol[i * 3 + 2] = 0;
        continue;
      }
      particleVel[i * 3 + 1] -= 4.6 * dt;
      const drag = Math.exp(-1.6 * dt);
      particleVel[i * 3] *= drag;
      particleVel[i * 3 + 2] *= drag;
      particlePos[i * 3] += particleVel[i * 3] * dt;
      particlePos[i * 3 + 1] += particleVel[i * 3 + 1] * dt;
      particlePos[i * 3 + 2] += particleVel[i * 3 + 2] * dt;
      const fade = clamp(particleLife[i] / particleMaxLife[i], 0, 1);
      const eased = fade * fade * (3 - 2 * fade);
      particleCol[i * 3] = particleBase[i * 3] * eased;
      particleCol[i * 3 + 1] = particleBase[i * 3 + 1] * eased;
      particleCol[i * 3 + 2] = particleBase[i * 3 + 2] * eased;
    }
    if (any) {
      particleGeo.attributes.position.needsUpdate = true;
      particleGeo.attributes.color.needsUpdate = true;
    }
  }

  function resetHazards() {
    particleLife.fill(0);
    particlePos.fill(-9999);
    particleCol.fill(0);
    particleGeo.attributes.position.needsUpdate = true;
    particleGeo.attributes.color.needsUpdate = true;
    // Place hazards immediately so no wisp flashes at the origin for one frame.
    updateHazards(0, new THREE.Vector3(0, 10, 100), 1);
  }

  function update(dt, elapsed, playerPos) {
    windUniform.value = elapsed;
    haloMat.opacity = 0.55 + Math.sin(elapsed * 2.3) * 0.06;
    portalMat.uniforms.uTime.value = elapsed;
    portalRing.rotation.z = elapsed * 0.18;
    gateHaloMat.opacity = 0.36 + Math.sin(elapsed * 1.8) * 0.06;
    const pulse = 8.4 + Math.sin(elapsed * 1.5) * 0.35;
    gateHalo.scale.setScalar(pulse);
    wispAuraMat.opacity = 0.34 + Math.sin(elapsed * 3.2) * 0.06;
    updateMotes(elapsed);
    updateHazards(elapsed, playerPos, dt);
    updateParticles(dt);
  }

  // Initial placement
  updateMotes(0);
  resetHazards();

  return {
    root,
    islands,
    motes,
    hazards,
    totalMotes,
    finishIsland: finalIsland,
    gateGround,
    gateCenter: new THREE.Vector3(finalIsland.cx, gateGround + 3.0, GATE_Z),
    update,
    collectMote,
    resetMotes,
    resetHazards,
    burst,
  };
}

/** Re-export for callers that only import world.js. */
export { paintGeometry };
