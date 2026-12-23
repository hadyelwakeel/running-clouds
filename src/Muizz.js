import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const length = 56.5;
export const path = () => 0;
export const sections = ['Bab Zuweila', 'Khan Alley', 'Al-Muizz', 'Al-Hakim Mosque'];
export const section = (d) => sections[Math.min(3, Math.max(0, Math.floor((d / length) * 4)))];

export const platforms = [{ start: -2, end: length + 2, x: 0, halfWidth: 2.5, height: 0.5 }];

function rand(a, b) { return a + Math.random() * (b - a); }

export const motes = Array.from({ length: 36 }, (_, i) => {
  const d = 2.2 + i * 1.45;
  const lane = (i % 5) - 2; // -2..2
  return { id: i, x: lane * 0.95, y: 1.0 + (i % 3) * 0.55, z: -d };
});

export function isMuizzUnlocked() { return true; }

export function newMuizzRun() {
  const collected = new Set();
  return {
    collect(id) { if (!Number.isInteger(id) || id < 0 || id >= motes.length || collected.has(id)) return false; collected.add(id); return true; },
    get score() { return collected.size; },
    has(id) { return collected.has(id); },
    finished(x, d) { return d >= length - 1.5 && Math.abs(x) <= 2.8; },
  };
}

export async function createMuizz(scene, url = '/assets/maps/Muizz_Street_Optimized.glb') {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const root = new T.Group();
  const old = [scene.background, scene.fog];
  scene.add(root);
  scene.background = new T.Color(0xd7c7ad);
  scene.fog = new T.Fog(0xd7c7ad, 18, 75);

  const model = gltf.scene;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = true;
      if (o.material) { o.material.side = T.FrontSide; }
    }
  });
  root.add(model);

  // simple lights
  const hemi = new T.HemisphereLight(0xfff1d8, 0x8b7355, 1.15);
  root.add(hemi);
  const sun = new T.DirectionalLight(0xffe6bf, 1.1);
  sun.position.set(8, 20, 10);
  root.add(sun);

  // invisible collision boxes for side stalls/walls (keep player in street)
  const blockers = [];
  const blockerMat = new T.MeshBasicMaterial({ visible: false });
  function addBlock(x, y, z, sx, sy, sz) {
    const m = new T.Mesh(new T.BoxGeometry(sx, sy, sz), blockerMat);
    m.position.set(x, y, z);
    root.add(m);
    blockers.push({ minX: x - sx/2, maxX: x + sx/2, minZ: z - sz/2, maxZ: z + sz/2, minY: y - sy/2, maxY: y + sy/2 });
  }
  // side walls/stalls along street
  for (let z = -3; z > -56; z -= 4) {
    addBlock(-3.3, 1.5, z, 1.2, 3, 4.2);
    addBlock(3.3, 1.5, z, 1.2, 3, 4.2);
  }
  // end gate area walls leave opening
  addBlock(-4.2, 2, -55, 2.5, 4, 3);
  addBlock(4.2, 2, -55, 2.5, 4, 3);

  // finish marker
  const finishGeo = new T.RingGeometry(0.8, 1.2, 32);
  const finishMat = new T.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.6, side: T.DoubleSide });
  const finish = new T.Mesh(finishGeo, finishMat);
  finish.rotation.x = -Math.PI/2;
  finish.position.set(0, 0.62, -54.5);
  root.add(finish);

  const raycaster = new T.Raycaster();
  const down = new T.Vector3(0,-1,0);
  function groundAt(x, z) {
    raycaster.set(new T.Vector3(x, 8, z), down);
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
      if (dx*dx + dz*dz < radius*radius) return true;
    }
    return false;
  }

  function update() {}

  function dispose() {
    root.removeFromParent();
    model.traverse((o) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach(m => m.dispose?.()); else o.material?.dispose?.();
      }
    });
    finishGeo.dispose(); finishMat.dispose();
    scene.background = old[0]; scene.fog = old[1];
  }

  return { root, update, dispose, groundAt, collide, blockers, length };
}
