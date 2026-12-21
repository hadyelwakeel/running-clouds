import * as THREE from 'three';
import { clamp, damp, lerp } from './utils.js';

const RUN_SPEED_REF = 8.8;

/**
 * Nimbus — a small cloud spirit with a coral scarf.
 * The model faces -Z. Its origin sits at foot level so physics stays simple.
 */
export function createNimbus() {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const cloudMat = new THREE.MeshPhysicalMaterial({
    color: '#fff8f0',
    roughness: 0.7,
    metalness: 0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.5,
    sheen: 0.7,
    sheenColor: new THREE.Color('#ffe4cd'),
    sheenRoughness: 0.6,
  });
  const bootMat = new THREE.MeshStandardMaterial({ color: '#ef7656', roughness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#18223c', roughness: 0.22, metalness: 0.05 });
  const cheekMat = new THREE.MeshStandardMaterial({ color: '#ff9f8e', roughness: 0.85 });
  const whiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });

  const sphereGeo = new THREE.SphereGeometry(1, 26, 18);
  const shadowed = (mesh) => {
    mesh.castShadow = true;
    return mesh;
  };

  // ——— Puffy body cluster ———
  const puffs = [
    { p: [0, 1.0, 0], r: [0.63, 0.62, 0.6] },
    { p: [-0.46, 0.89, 0.02], r: [0.41, 0.4, 0.4] },
    { p: [0.46, 0.9, 0.02], r: [0.43, 0.42, 0.41] },
    { p: [0, 0.9, 0.3], r: [0.48, 0.46, 0.43] },
    { p: [-0.17, 1.34, 0.03], r: [0.37, 0.34, 0.34] },
    { p: [0.2, 1.38, 0.06], r: [0.31, 0.29, 0.3] },
    { p: [0.02, 1.22, 0.32], r: [0.38, 0.36, 0.36] },
    { p: [-0.38, 1.14, 0.26], r: [0.32, 0.33, 0.32] },
    { p: [0.38, 1.14, 0.26], r: [0.33, 0.34, 0.32] },
  ];
  const bodyGroup = new THREE.Group();
  for (const puff of puffs) {
    const mesh = shadowed(new THREE.Mesh(sphereGeo, cloudMat));
    mesh.position.set(...puff.p);
    mesh.scale.set(...puff.r);
    bodyGroup.add(mesh);
  }
  rig.add(bodyGroup);

  // ——— Face (front is -Z) ———
  const face = new THREE.Group();
  rig.add(face);

  const eyeGeo = new THREE.SphereGeometry(1, 18, 14);
  for (const side of [-1, 1]) {
    const eye = shadowed(new THREE.Mesh(eyeGeo, darkMat));
    eye.position.set(side * 0.205, 1.055, -0.565);
    eye.scale.set(0.073, 0.092, 0.055);
    face.add(eye);

    const spark = new THREE.Mesh(eyeGeo, whiteMat);
    spark.position.set(side * 0.205 - 0.022, 1.087, -0.614);
    spark.scale.setScalar(0.023);
    face.add(spark);

    const spark2 = new THREE.Mesh(eyeGeo, whiteMat);
    spark2.position.set(side * 0.205 + 0.024, 1.035, -0.614);
    spark2.scale.setScalar(0.011);
    face.add(spark2);

    const cheek = new THREE.Mesh(sphereGeo, cheekMat);
    cheek.position.set(side * 0.385, 0.915, -0.475);
    cheek.scale.set(0.1, 0.058, 0.035);
    cheek.rotation.y = side * 0.55;
    face.add(cheek);

    // Brows give a determined, friendly expression (slightly hidden in fluff).
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.022), darkMat);
    brow.position.set(side * 0.205, 1.175, -0.548);
    brow.rotation.z = side * -0.16;
    brow.rotation.x = -0.25;
    face.add(brow);
  }

  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.013, 6, 14, Math.PI), darkMat);
  smile.position.set(0, 0.935, -0.598);
  smile.rotation.z = Math.PI;
  smile.rotation.x = -0.08;
  face.add(smile);

  // ——— Coral scarf collar + streaming tail ———
  const scarfMats = ['#ef6d50', '#f47c5c', '#fb9270', '#ffad86', '#ffc79f', '#ffe0bf'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }),
  );
  const collar = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.062, 8, 24), scarfMats[0]));
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1.1, 0.84, 1);
  collar.position.set(0, 0.715, 0.03);
  rig.add(collar);

  const knot = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), scarfMats[1]));
  knot.position.set(0.38, 0.76, 0.32);
  rig.add(knot);

  const scarfSegments = [];
  let parent = new THREE.Group();
  parent.position.set(0.38, 0.76, 0.36);
  rig.add(parent);
  const SEGMENTS = 8;
  for (let i = 0; i < SEGMENTS; i++) {
    const seg = new THREE.Group();
    const w = lerp(0.19, 0.075, i / (SEGMENTS - 1));
    const len = lerp(0.3, 0.26, i / (SEGMENTS - 1));
    const mesh = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, 0.036, len), scarfMats[Math.min(scarfMats.length - 1, i)]));
    mesh.position.z = len / 2;
    seg.add(mesh);
    if (i > 0) seg.position.z = scarfSegments[i - 1].len;
    seg.userData.len = len;
    parent.add(seg);
    parent = seg;
    scarfSegments.push(seg);
    seg.userData.len = len;
  }

  // ——— Arms ———
  const armGeo = new THREE.SphereGeometry(1, 14, 10);
  const armL = shadowed(new THREE.Mesh(armGeo, cloudMat));
  armL.position.set(-0.76, 0.93, -0.02);
  armL.scale.set(0.15, 0.25, 0.16);
  armL.rotation.z = -0.42;
  rig.add(armL);
  const armR = shadowed(new THREE.Mesh(armGeo, cloudMat));
  armR.position.set(0.77, 0.94, -0.02);
  armR.scale.set(0.15, 0.25, 0.16);
  armR.rotation.z = 0.42;
  rig.add(armR);

  // ——— Legs + coral boots (pivot at hips) ———
  const legGeo = new THREE.CapsuleGeometry(0.06, 0.25, 4, 8);
  const bootGeo = new THREE.SphereGeometry(1, 14, 10);
  function makeLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.25, 0.52, 0.02);
    const limb = shadowed(new THREE.Mesh(legGeo, cloudMat));
    limb.position.y = -0.17;
    leg.add(limb);
    const boot = shadowed(new THREE.Mesh(bootGeo, bootMat));
    boot.position.set(0, -0.37, -0.075);
    boot.scale.set(0.135, 0.095, 0.21);
    leg.add(boot);
    rig.add(leg);
    return leg;
  }
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // ——— Animation state ———
  let phase = 0;
  let idleTime = 0;
  let squash = 0;
  let lean = 0;
  let wasGrounded = true;

  function land(impact = 6) {
    squash = Math.min(0.24, Math.abs(impact) * 0.018);
  }
  function jump() {
    squash = -0.1;
  }

  /**
   * @param {number} dt
   * @param {{speed:number, grounded:boolean, vy:number, celebrate?:boolean, stunned?:number}} state
   */
  function update(dt, state) {
    const speed = state.speed || 0;
    const runT = clamp(speed / RUN_SPEED_REF, 0, 1);
    const grounded = !!state.grounded;
    const celebrate = !!state.celebrate;
    idleTime += dt;

    if (grounded && runT > 0.04) phase += dt * (7.5 + 5.5 * runT);
    else if (grounded) phase += dt * 1.5;

    if (!wasGrounded && grounded) {
      // handled via land() from the game loop; fallback for safety
      if (squash === 0) squash = 0.12;
    }
    wasGrounded = grounded;

    squash = damp(squash, 0, 10, dt);
    const airStretch = grounded ? 0 : clamp(state.vy * 0.009, -0.07, 0.08);
    const idleBob = grounded ? (runT > 0.04 ? Math.abs(Math.sin(phase)) * 0.085 * runT : Math.sin(idleTime * 1.7) * 0.028 + 0.028) : 0.02;
    const celebrateHop = celebrate && grounded ? Math.abs(Math.sin(idleTime * 5.2)) * 0.24 : 0;

    rig.position.y = damp(rig.position.y, idleBob + celebrateHop, 14, dt);
    rig.scale.set(1 + squash * 0.55 - airStretch * 0.4, 1 - squash + airStretch, 1 + squash * 0.55 - airStretch * 0.4);

    // Lean into the run, pitch slightly with vertical speed in the air.
    let leanTarget;
    if (celebrate) leanTarget = -0.06 + Math.sin(idleTime * 5.2) * 0.04;
    else if (grounded) leanTarget = runT * 0.13 + Math.sin(phase * 2) * 0.018 * runT;
    else leanTarget = clamp(-state.vy * 0.012, -0.14, 0.17);
    lean = damp(lean, leanTarget, 10, dt);
    rig.rotation.x = lean;
    rig.rotation.z = damp(
      rig.rotation.z,
      celebrate ? Math.sin(idleTime * 2.6) * 0.06 : grounded ? Math.sin(phase) * 0.04 * runT : 0,
      10,
      dt,
    );

    // Legs
    const swing = grounded && runT > 0.04 ? Math.sin(phase) * 0.95 * runT : 0;
    let legLTarget, legRTarget;
    if (celebrate) {
      legLTarget = Math.sin(idleTime * 5.2) * 0.35;
      legRTarget = -Math.sin(idleTime * 5.2) * 0.35;
    } else if (grounded) {
      legLTarget = swing;
      legRTarget = -swing;
    } else {
      legLTarget = state.vy > 0 ? 0.62 : 0.3;
      legRTarget = state.vy > 0 ? -0.42 : -0.18;
    }
    legL.rotation.x = damp(legL.rotation.x, legLTarget, 18, dt);
    legR.rotation.x = damp(legR.rotation.x, legRTarget, 18, dt);

    // Arms
    let armLTarget, armRTarget, armZ;
    if (celebrate) {
      armLTarget = -2.3 + Math.sin(idleTime * 6) * 0.25;
      armRTarget = -2.3 - Math.sin(idleTime * 6) * 0.25;
      armZ = 0.55;
    } else if (!grounded) {
      armLTarget = state.vy > 0 ? -0.4 : -0.1;
      armRTarget = state.vy > 0 ? -0.4 : -0.1;
      armZ = 0.75;
    } else {
      armLTarget = runT > 0.04 ? -swing * 0.65 : Math.sin(idleTime * 1.7) * 0.06;
      armRTarget = runT > 0.04 ? swing * 0.65 : -Math.sin(idleTime * 1.7) * 0.06;
      armZ = 0.42;
    }
    armL.rotation.x = damp(armL.rotation.x, armLTarget, 14, dt);
    armR.rotation.x = damp(armR.rotation.x, armRTarget, 14, dt);
    armL.rotation.z = damp(armL.rotation.z, -armZ, 12, dt);
    armR.rotation.z = damp(armR.rotation.z, armZ, 12, dt);

    // Scarf: droops at rest, streams out behind while running, waves constantly.
    const stream = celebrate ? 0.25 : lerp(0.82, 0.08, Math.pow(runT, 0.7));
    const airLift = grounded ? 0 : clamp(state.vy * 0.028, -0.28, 0.16);
    const waveAmp = lerp(0.1, 0.2, runT);
    for (let i = 0; i < scarfSegments.length; i++) {
      const seg = scarfSegments[i];
      const targetX = (i === 0 ? 0.22 : 0.0) + stream + airLift + Math.sin(idleTime * 5.4 - i * 0.78 + phase * 0.35) * waveAmp;
      const targetY = Math.sin(idleTime * 3.6 - i * 0.62) * lerp(0.08, 0.2, runT);
      seg.rotation.x = damp(seg.rotation.x, targetX, 9, dt);
      seg.rotation.y = damp(seg.rotation.y, targetY, 8, dt);
      seg.rotation.z = Math.sin(idleTime * 4.4 - i * 0.5) * 0.11 * runT;
    }

    // Face squints happily when celebrating.
    if (celebrate) {
      face.scale.y = damp(face.scale.y, 0.82 + Math.sin(idleTime * 5.2) * 0.04, 8, dt);
    } else {
      face.scale.y = damp(face.scale.y, 1, 8, dt);
    }
  }

  return { group: root, rig, update, land, jump };
}
