import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const length = 56.5;
export const path = () => 0;
export const sections = ['Bab Zuweila', 'Khan Alley', 'Al-Muizz', 'Al-Hakim Mosque'];
export const section = (d) => sections[Math.min(3, Math.max(0, Math.floor((d / length) * 4)))];

/** Ground band used by the shared movement code. */
export const platforms = [{ start: -2, end: length + 2, x: 0, halfWidth: 2.8, height: 0.5 }];

function rand(a, b) { return a + Math.random() * (b - a); }

/** Coins across the full walkable width and reachable jump heights. */
export const motes = Array.from({ length: 42 }, (_, i) => {
  const d = 2.5 + i * 1.25;
  const lane = ((i % 7) - 3) * 0.75; // spread across width (-2.25..2.25)
  const y = 1.0 + (i % 4) * 0.45 + (i % 5 === 0 ? 0.7 : 0); // reachable jump heights
  return { id: i, x: lane, y, z: -d };
});

export function isMuizzUnlocked() { return true; }

export function newMuizzRun() {
  const collected = new Set();
  return {
    collect(id) {
      if (!Number.isInteger(id) || id < 0 || id >= motes.length || collected.has(id)) return false;
      collected.add(id);
      return true;
    },
    get score() { return collected.size; },
    has(id) { return collected.has(id); },
    // Finish at the mosque end of the street.
    finished(x, d) { return d >= length - 1.8 && Math.abs(x) <= 2.8; },
  };
}

export async function createMuizz(scene, url = '/assets/Muizz_Street_Optimized.glb') {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const root = new T.Group();
  const old = [scene.background, scene.fog];
  scene.add(root);
  scene.background = new T.Color(0xd7c7ad);
  scene.fog = new T.Fog(0xd7c7ad, 18, 80);

  const model = gltf.scene;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
      if (o.material) { o.material.side = T.FrontSide; }
    }
  });
  root.add(model);

  const hemi = new T.HemisphereLight(0xfff1d8, 0x8b7355, 1.15);
  root.add(hemi);
  const sun = new T.DirectionalLight(0xffe6bf, 1.1);
  sun.position.set(8, 20, 10);
  root.add(sun);
  const fill = new T.DirectionalLight(0xfff3dc, 0.35);
  fill.position.set(-10, 10, -10);
  root.add(fill);

  // Invisible collision boxes: keep player inside the street and away from stalls/buildings.
  const blockers = [];
  const blockerMat = new T.MeshBasicMaterial({ visible: false });
  function addBlock(x, y, z, sx, sy, sz) {
    const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), blockerMat);
    m.position.set(x, y, z);
    root.add(m);
    blockers.push({ minX: x - sx / 2, maxX: x + sx / 2, minZ: z - sz / 2, maxZ: z + sz / 2, minY: y - sy / 2, maxY: y + sy / 2 });
  }
  // Side stalls/walls along the street (leave the central road clear).
  for (let z = -3; z > -56; z -= 4) {
    addBlock(-3.3, 1.5, z, 1.2, 3, 4.2);
    addBlock(3.3, 1.5, z, 1.2, 3, 4.2);
  }
  // End area walls leave an opening toward the mosque.
  addBlock(-4.2, 2, -55, 2.5, 4, 3);
  addBlock(4.2, 2, -55, 2.5, 4, 3);

  // Finish marker near the mosque.
  const finishGeo = new T.RingGeometry(0.8, 1.25, 32);
  const finishMat = new T.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.65, side: T.DoubleSide });
  const finish = new T.Mesh(finishGeo, finishMat);
  finish.rotation.x = -Math.PI / 2;
  finish.position.set(0, 0.62, -54.5);
  root.add(finish);

  const raycaster = new T.Raycaster();
  const down = new T.Vector3(0, -1, 0);
  const upOrigin = new T.Vector3();
  function groundAt(x, z) {
    upOrigin.set(x, 12, z);
    raycaster.set(upOrigin, down);
    const hits = raycaster.intersectObject(model, true);
    if (hits && hits.length) return hits[0].point.y;
    return 0.5;
  }

  function collide(x, z, radius = 0.35) {
    for (const b of blockers) {
      const cx = Math.max(b.minX, Math.min(b.maxX, x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, z));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  function clampX(x) {
    // Keep camera/player inside the street corridor.
    return Math.max(-2.6, Math.min(2.6, x));
  }

  function update() {}

  function dispose() {
    root.removeFromParent();
    model.traverse((o) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.()); else o.material?.dispose?.();
      }
    });
    finishGeo.dispose(); finishMat.dispose();
    scene.background = old[0]; scene.fog = old[1];
  }

  return { root, update, dispose, groundAt, collide, clampX, blockers, length };
}
