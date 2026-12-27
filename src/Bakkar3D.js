import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

function makeGLTFLoader() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

let cache = null;

/**
 * Load the coloured Bakkar stand GLB (its real baked textures), the animated
 * Bakkar Running/Walking GLB (untextured) and the wooden rowboat STL once.
 * The stand model's real colours are transferred onto the animated mesh so
 * Bakkar keeps his exact colours in every animation.
 */
export async function loadBakkarAssets(baseUrl = '/models/') {
  if (cache) return cache;
  const gltfLoader = makeGLTFLoader();
  const stlLoader = new STLLoader();
  const [gltf, standGltf, boatGeo] = await Promise.all([
    gltfLoader.loadAsync(baseUrl + 'bakkar-running.glb'),
    gltfLoader.loadAsync(baseUrl + 'bakkar-stand-colored.glb'),
    stlLoader.loadAsync(baseUrl + 'wooden-rowboat.stl'),
  ]);
  transferColours(gltf.scene, standGltf.scene);

  // STL is Z-up in centimetres (~123 x 124 x 50); convert to Y-up metres.
  boatGeo.rotateX(-Math.PI / 2);
  boatGeo.computeBoundingBox();
  const bb = boatGeo.boundingBox;
  const size = new T.Vector3(); bb.getSize(size);
  const scale = 3.0 / Math.max(size.x, size.z);
  boatGeo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  boatGeo.scale(scale, scale, scale);
  boatGeo.computeVertexNormals();
  boatGeo.computeBoundingBox();

  cache = { scene: gltf.scene, animations: gltf.animations, boatGeo };
  return cache;
}

/** Sample the textured Stand GLB and paint its real colours onto the animated GLB. */
function transferColours(animRoot, standRoot) {
  standRoot.updateMatrixWorld(true);
  animRoot.updateMatrixWorld(true);
  let standMesh = null;
  standRoot.traverse((o) => {
    if (!standMesh && o.isMesh && o.material?.map?.image && o.geometry?.attributes?.uv) standMesh = o;
  });
  let animMesh = null;
  animRoot.traverse((o) => { if (!animMesh && o.isMesh && o.geometry?.attributes?.position) animMesh = o; });
  if (!standMesh || !animMesh) return paintFallback(animMesh);

  const img = standMesh.material.map.image;
  const cw = Math.min(1024, img.width || 512), ch = Math.min(1024, img.height || 512);
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, cw, ch);
  const pixels = ctx.getImageData(0, 0, cw, ch).data;

  const sp = standMesh.geometry.attributes.position;
  const suv = standMesh.geometry.attributes.uv;
  const idx = standMesh.geometry.index;
  const triCount = idx ? idx.count / 3 : sp.count / 3;
  const sv = new T.Vector3();

  // Align stand model (centred around y=0) to animated model (feet at y=0).
  let minY = Infinity;
  for (let i = 0; i < sp.count; i++) {
    sv.fromBufferAttribute(sp, i).applyMatrix4(standMesh.matrixWorld);
    if (sv.y < minY) minY = sv.y;
  }
  const yShift = -minY;

  const cell = 0.05, inv = 1 / cell;
  const fine = new Map(), coarse = new Map();
  const maxSamples = Math.ceil(triCount) * 3;
  const sx = new Float32Array(maxSamples), sy = new Float32Array(maxSamples), sz = new Float32Array(maxSamples);
  const sr = new Float32Array(maxSamples), sg = new Float32Array(maxSamples), sb = new Float32Array(maxSamples);
  const color = new T.Color();
  let n = 0;
  const store = (x, y, z, u, v) => {
    const px = Math.max(0, Math.min(cw - 1, Math.round((((u % 1) + 1) % 1) * (cw - 1))));
    const vv = ((v % 1) + 1) % 1;
    const py = Math.max(0, Math.min(ch - 1, Math.round((standMesh.material.map.flipY ? 1 - vv : vv) * (ch - 1))));
    const o = (py * cw + px) * 4;
    // sRGB -> linear for vertex colours.
    color.setRGB(pixels[o] / 255, pixels[o + 1] / 255, pixels[o + 2] / 255, T.SRGBColorSpace);
    const k = n++;
    sx[k] = x; sy[k] = y; sz[k] = z; sr[k] = color.r; sg[k] = color.g; sb[k] = color.b;
    const key = `${Math.floor(x * inv)},${Math.floor(y * inv)},${Math.floor(z * inv)}`;
    if (!fine.has(key)) fine.set(key, []);
    fine.get(key).push(k);
    const ck = `${Math.floor(x * 5)},${Math.floor(y * 5)},${Math.floor(z * 5)}`;
    if (!coarse.has(ck)) coarse.set(ck, []);
    coarse.get(ck).push(k);
  };

  const getV = (i) => {
    const k = idx ? idx.getX(i) : i;
    sv.fromBufferAttribute(sp, k).applyMatrix4(standMesh.matrixWorld);
    return [sv.x, sv.y + yShift, sv.z, suv.getX(k), suv.getY(k)];
  };
  // Three samples per triangle (centroid + 2 offsets) give dense coverage.
  for (let t = 0; t < triCount; t++) {
    const a = getV(t * 3), b = getV(t * 3 + 1), c = getV(t * 3 + 2);
    store((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3,
      (a[3] + b[3] + c[3]) / 3, (a[4] + b[4] + c[4]) / 3);
    store(a[0] * 0.6 + b[0] * 0.2 + c[0] * 0.2, a[1] * 0.6 + b[1] * 0.2 + c[1] * 0.2, a[2] * 0.6 + b[2] * 0.2 + c[2] * 0.2,
      a[3] * 0.6 + b[3] * 0.2 + c[3] * 0.2, a[4] * 0.6 + b[4] * 0.2 + c[4] * 0.2);
    store(b[0] * 0.6 + a[0] * 0.2 + c[0] * 0.2, b[1] * 0.6 + a[1] * 0.2 + c[1] * 0.2, b[2] * 0.6 + a[2] * 0.2 + c[2] * 0.2,
      b[3] * 0.6 + a[3] * 0.2 + c[3] * 0.2, b[4] * 0.6 + a[4] * 0.2 + c[4] * 0.2);
  }

  const ap = animMesh.geometry.attributes.position;
  const colors = new Float32Array(ap.count * 3);
  const am = animMesh.matrixWorld;
  let last = 0;
  for (let i = 0; i < ap.count; i++) {
    sv.fromBufferAttribute(ap, i).applyMatrix4(am);
    const x = sv.x, y = sv.y, z = sv.z;
    let best = -1, bestD = 1e9;
    const cx = Math.floor(x * inv), cy = Math.floor(y * inv), cz = Math.floor(z * inv);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = fine.get(`${cx + dx},${cy + dy},${cz + dz}`);
      if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const p = list[j];
        const ex = sx[p] - x, ey = sy[p] - y, ez = sz[p] - z;
        const d = ex * ex + ey * ey + ez * ez;
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    if (best < 0) {
      const ck = `${Math.floor(x * 5)},${Math.floor(y * 5)},${Math.floor(z * 5)}`;
      const list = coarse.get(ck);
      if (list) for (let j = 0; j < list.length; j++) {
        const p = list[j];
        const ex = sx[p] - x, ey = sy[p] - y, ez = sz[p] - z;
        const d = ex * ex + ey * ey + ez * ez;
        if (d < bestD) { bestD = d; best = p; }
      }
    }
    if (best >= 0) { colors[i * 3] = sr[best]; colors[i * 3 + 1] = sg[best]; colors[i * 3 + 2] = sb[best]; }
    else { colors[i * 3] = last || 0.9; colors[i * 3 + 1] = last || 0.85; colors[i * 3 + 2] = last || 0.72; }
    last = (last * 7 + colors[i * 3]) / 8;
  }
  animMesh.geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  animMesh.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.02, side: T.DoubleSide });
}

function paintFallback(mesh) {
  if (!mesh) return;
  const pos = mesh.geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3).fill(0.9);
  mesh.geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  mesh.material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: T.DoubleSide });
}

/** Clone the skinned GLB with its own animation mixer and bone lookup. */
export function createBakkarInstance() {
  if (!cache) return null;
  const group = cloneSkinned(cache.scene);
  const mixer = new T.AnimationMixer(group);
  const bones = {}, defaults = {};
  group.traverse((o) => {
    if (o.isBone) {
      bones[o.name] = o;
      defaults[o.name] = { x: o.rotation.x, y: o.rotation.y, z: o.rotation.z };
    }
  });
  const actions = {};
  for (const clip of cache.animations) actions[clip.name] = mixer.clipAction(clip);
  return { group, mixer, bones, defaults, actions };
}

/** Wooden rowboat mesh from the STL, ready to place on the waterline. */
export function createBoatMesh() {
  if (!cache) return null;
  return new T.Mesh(cache.boatGeo, new T.MeshStandardMaterial({
    color: 0xa8703e, roughness: 0.86, metalness: 0.02, side: T.DoubleSide,
  }));
}

export function hasBakkarAssets() { return !!cache; }

// --- Magnific textured hero GLBs (Run/Idle/Jump/Hit + Row for Nile) ---
const magnificCache = {};
const MAGNIFIC_CONFIG = {
  bakkar: { file: 'Bakkar_Run_Idle_Jump_Hit_Row.glb', scale: 2.05 / 1.7 },
  girl:   { file: 'Sofi_Run_Idle_Jump_Hit.glb',       scale: 2.05 / 1.2, rowFile: 'Sofi_Row.glb' },
  // Bobo: use the arms-open jump GLB as the base model/Jump, and pull
  // Run/Idle/Hit from the main Bobo GLB; Row (Nile) comes from Bobo_Row.glb.
  bobo:   { file: 'Bobo_Jump_Arms_Open.glb',          scale: 2.05 / 1.7, extraAnimFile: 'Bobo_Run_Idle_Jump_Hit.glb', rowFile: 'Bobo_Row.glb' },
  mazin:  { file: 'Mazin_Run.glb',  scale: 0.92, extraAnimFile: 'Mazin_Run_Idle_Jump_Hit_Row.glb', jumpFile: 'Mazin_Jump.glb', idleFile: 'Mazin_Idle.glb' },
  hady:   { file: 'Hady_Run.glb', scale: 1.0, extraAnimFile: 'Hady_Run_Idle_Jump_Hit_Row.glb', idleFile: 'Hady_Idle.glb', jumpFile: 'Hady_Jump.glb', hitFile: 'Hady_Hit.glb' },
  trikos: { file: 'Trikos_Run_Idle_Jump_Hit_Row.glb', scale: 1.0 },
};

export async function loadMagnificHero(heroId, baseUrl = '/assets/') {
  const cfg = MAGNIFIC_CONFIG[heroId];
  if (!cfg) return null;
  if (magnificCache[heroId]) return magnificCache[heroId];
  const gltf = await makeGLTFLoader().loadAsync(baseUrl + cfg.file);
  // Keep the model's own baked texture/colours intact.
  gltf.scene.traverse((o) => { if (o.isMesh && o.material) o.material.side = T.DoubleSide; });
  let animations = (gltf.animations || []).slice();
  // Normalize common clip names (some GLBs use Armature|RunFast|baselayer etc.)
  const ensureClipName = (want, patterns) => {
    if (animations.find((a) => a.name === want)) return;
    const found = animations.find((a) => patterns.some((p) => p.test(a.name)));
    if (found) { const c = found.clone(); c.name = want; animations.push(c); }
  };
  ensureClipName('Run', [/^Run/i, /RunFast/i, /\|Run/i]);
  ensureClipName('Idle', [/^Idle/i, /\|Idle/i]);
  ensureClipName('Jump', [/^Jump/i, /\|Jump/i]);
  ensureClipName('Hit', [/^Hit/i, /\|Hit/i]);
  ensureClipName('Row', [/^Row/i, /\|Row/i]);

  // Optional extra animation source (e.g. Bobo: base is arms-open jump GLB,
  // Run/Idle/Hit come from the main GLB).
  if (cfg.extraAnimFile) {
    try {
      const extra = await makeGLTFLoader().loadAsync(baseUrl + cfg.extraAnimFile);
      const extraAnims = extra.animations || [];
      const byName = new Map(animations.map((a) => [a.name, a]));
      // Normalize the base clip name to Jump if it's the only/primary one.
      if (!byName.has('Jump') && animations.length === 1) {
        animations[0].name = 'Jump';
        byName.clear(); byName.set('Jump', animations[0]);
      }
      for (const a of extraAnims) {
        if (!byName.has(a.name)) byName.set(a.name, a);
      }
      // Ensure we have a Jump: prefer the one already present (from base file).
      animations = [...byName.values()];
    } catch (err) { console.warn('[hero3d] extra anim load failed', heroId, err); }
  }

  // Optional dedicated jump clip override.
  if (cfg.jumpFile) {
    try {
      const j = await makeGLTFLoader().loadAsync(baseUrl + cfg.jumpFile);
      const jumpClip = (j.animations || [])[0];
      if (jumpClip) {
        jumpClip.name = 'Jump';
        animations = animations.filter((a) => a.name !== 'Jump').concat([jumpClip]);
      }
    } catch (err) { console.warn('[hero3d] jump override failed', heroId, err); }
  }

  // Optional dedicated idle clip override.
  if (cfg.idleFile) {
    try {
      const g = await makeGLTFLoader().loadAsync(baseUrl + cfg.idleFile);
      const idleClip = (g.animations || [])[0];
      if (idleClip) {
        idleClip.name = 'Idle';
        animations = animations.filter((a) => a.name !== 'Idle').concat([idleClip]);
      }
    } catch (err) { console.warn('[hero3d] idle override failed', heroId, err); }
  }

  // Optional dedicated hit clip override.
  if (cfg.hitFile) {
    try {
      const g = await makeGLTFLoader().loadAsync(baseUrl + cfg.hitFile);
      const hitClip = (g.animations || [])[0];
      if (hitClip) {
        hitClip.name = 'Hit';
        animations = animations.filter((a) => a.name !== 'Hit').concat([hitClip]);
      }
    } catch (err) { console.warn('[hero3d] hit override failed', heroId, err); }
  }

  // Optional Row clip (for the Nile rowing stage). Kept separate so base map
  // assets don't need Row baked into every hero GLB.
  if (cfg.rowFile) {
    try {
      const rg = await makeGLTFLoader().loadAsync(baseUrl + cfg.rowFile);
      const rowClip = (rg.animations || []).find((a) => a.name === 'Row') || (rg.animations || [])[0];
      if (rowClip) {
        rowClip.name = 'Row';
        animations = animations.filter((a) => a.name !== 'Row').concat([rowClip]);
      }
    } catch (err) { console.warn('[hero3d] row clip load failed', heroId, err); }
  }
  magnificCache[heroId] = { scene: gltf.scene, animations, scale: cfg.scale };
  return magnificCache[heroId];
}

export function createMagnificHeroInstance(heroId) {
  const cache = magnificCache[heroId];
  if (!cache) return null;
  const group = cloneSkinned(cache.scene);
  const mixer = new T.AnimationMixer(group);
  const bones = {}, defaults = {};
  group.traverse((o) => {
    if (o.isBone) {
      bones[o.name] = o;
      defaults[o.name] = { x: o.rotation.x, y: o.rotation.y, z: o.rotation.z };
    }
  });
  const actions = {};
  for (const clip of cache.animations) actions[clip.name] = mixer.clipAction(clip);
  group.scale.setScalar(cache.scale || 1);
  // Auto-ground the model so feet sit on y=0 (prevents floating/sinking).
  group.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(group);
  if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 0.01) {
    group.position.y -= box.min.y;
  }
  return { group, mixer, bones, defaults, actions };
}

export function hasMagnificHero(heroId) { return !!magnificCache[heroId]; }

export function disposeMagnificHero(heroId) {
  const c = magnificCache[heroId];
  if (!c) return;
  try {
    c.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
            if (m[k]) m[k].dispose?.();
          }
          m.dispose?.();
        });
      }
    });
  } catch {}
  delete magnificCache[heroId];
}

// Backward-compat wrappers (Bakkar).
export async function loadBakkarMagnificRun(baseUrl = '/assets/') { return loadMagnificHero('bakkar', baseUrl); }
export function createBakkarMagnificInstance() { return createMagnificHeroInstance('bakkar'); }
