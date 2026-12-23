import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

let cache = null;

/** Load the 3D Bakkar GLB (Running/Walking) and wooden rowboat STL once. */
export async function loadBakkarAssets(baseUrl = '/models/') {
  if (cache) return cache;
  const gltfLoader = new GLTFLoader();
  const stlLoader = new STLLoader();
  const [gltf, boatGeo] = await Promise.all([
    gltfLoader.loadAsync(baseUrl + 'bakkar-running.glb'),
    stlLoader.loadAsync(baseUrl + 'wooden-rowboat.stl'),
  ]);
  paintBakkar(gltf.scene);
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

/** Paint the untextured GLB with the existing 2D Bakkar palette via vertex colours. */
function paintBakkar(root) {
  const c = new T.Color();
  const skin = new T.Color(0xd99b6c), hair = new T.Color(0x4b2a17);
  const capGreen = new T.Color(0x6fa534), capYellow = new T.Color(0xf2c438);
  const cream = new T.Color(0xf3e3c0), vestRed = new T.Color(0xd9452c), shoe = new T.Color(0xe59a2b);
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (y > 1.68) c.copy(capGreen);
      else if (y > 1.62) c.copy(capYellow);
      else if (y > 1.42) c.copy(z < 0.02 ? hair : skin);
      else if (y > 1.15) c.copy(Math.abs(x) > 0.21 ? cream : vestRed);
      else if (y > 0.92) c.copy(Math.abs(x) > 0.26 ? skin : (z > 0.06 ? cream : vestRed));
      else if (y > 0.14) c.copy(cream);
      else c.copy(shoe);
      // Subtle shading variation so the surface does not look flat.
      const j = 0.94 + 0.06 * Math.sin(x * 37 + y * 53 + z * 29);
      colors[i * 3] = c.r * j; colors[i * 3 + 1] = c.g * j; colors[i * 3 + 2] = c.b * j;
    }
    o.geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    o.material = new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.82, metalness: 0.02, side: T.DoubleSide,
    });
    o.castShadow = false;
    o.receiveShadow = false;
  });
}

/** Clone the skinned GLB with its own animation mixer and bone lookup. */
export function createBakkarInstance() {
  if (!cache) return null;
  const group = cloneSkinned(cache.scene);
  const mixer = new T.AnimationMixer(group);
  const bones = {};
  group.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const actions = {};
  for (const clip of cache.animations) actions[clip.name] = mixer.clipAction(clip);
  return { group, mixer, bones, actions };
}

/** Wooden rowboat mesh from the STL, ready to place on the waterline. */
export function createBoatMesh() {
  if (!cache) return null;
  const mesh = new T.Mesh(cache.boatGeo, new T.MeshStandardMaterial({
    color: 0xa8703e, roughness: 0.86, metalness: 0.02, side: T.DoubleSide,
  }));
  return mesh;
}

export function hasBakkarAssets() { return !!cache; }
