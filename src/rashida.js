import * as THREE from 'three';

const FRAME_NAMES = [
  'rashida_01_view_front.png',
  'rashida_02_view_frontleft.png',
  'rashida_03_view_left.png',
  'rashida_04_view_backleft.png',
  'rashida_05_view_back.png',
  'rashida_06_view_backright.png',
  'rashida_07_view_right.png',
  'rashida_08_view_frontright.png',
  'rashida_09_walk_01_lazy.png',
  'rashida_10_walk_02_headbob.png',
  'rashida_11_walk_03_earsflop.png',
  'rashida_12_walk_04_hoofup.png',
  'rashida_13_pose_lookback.png',
  'rashida_14_pose_chewing.png',
  'rashida_15_pose_sitting.png',
  'rashida_16_pose_jump.png',
];
const WALK_FRONT = [8, 9, 10, 11]; // 09-12
const CHEW = 13; // 14
const SIT = 14;  // 15
const JUMP = 15; // 16
const LOOKBACK = 12; // 13
const SIDE_LEFT = 2;
const SIDE_RIGHT = 6;

function damp(a, b, lambda, dt) { return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt)); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function rand(min, max) { return min + Math.random() * (max - min); }

export function createRashida(scene, baseUrl) {
  const loader = new THREE.TextureLoader();
  const textures = FRAME_NAMES.map((name) => {
    const t = loader.load(baseUrl + 'rashida/' + name);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  });
  const backwalk = Array.from({ length: 12 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    const t = loader.load(baseUrl + 'rashida-backwalk/rashida_backwalk_' + n + '.png');
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  });

  const height = 2.05 * 0.60;
  const width = height;
  const geo = new THREE.PlaneGeometry(width, height);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    map: backwalk[0],
    transparent: true,
    alphaTest: 0.08,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  scene.add(mesh);

  const shadowGeo = new THREE.CircleGeometry(height * 0.28, 18);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.01;
  shadow.renderOrder = 2;
  scene.add(shadow);

  const _scratchA = new THREE.Vector3();
  const _scratchB = new THREE.Vector3();
  const pos = new THREE.Vector3(0, 0, 2.5);
  const vel = new THREE.Vector3();
  const target = new THREE.Vector3(0, 0, 2.5);
  let walkClock = 0;
  let walkFrame = 0;
  let backClock = 0;
  let backFrame = 0;
  let idleTimer = 0;
  let idleSwitch = 0;
  let jumpTimer = 0;
  let jumpVy = 0;
  let airY = 0;
  let bob = 0;
  let rock = 0;
  let mode = 'follow'; // follow | ahead | side | chew | jump
  let modeTimer = 0;
  let sideSign = 1;

  function setTex(t) { if (mat.map !== t) { const first = !mat.map; mat.map = t; if (first) mat.needsUpdate = true; } }

  function pickMode() {
    const r = Math.random();
    if (r < 0.34) mode = 'follow';
    else if (r < 0.52) mode = 'ahead';
    else if (r < 0.70) { mode = 'side'; sideSign = Math.random() < 0.5 ? -1 : 1; }
    else if (r < 0.88) mode = 'chew';
    else mode = 'jump';
    modeTimer = rand(1.0, 2.4);
    if (mode === 'jump') { jumpTimer = 0.55; jumpVy = 3.2; }
  }

  function reset(x, y, z) {
    pos.set(x, y, z + 2.5);
    vel.set(0, 0, 0);
    target.copy(pos);
    walkClock = 0; walkFrame = 0; backClock = 0; backFrame = 0;
    idleTimer = 0; idleSwitch = 0; jumpTimer = 0; jumpVy = 0; airY = 0;
    bob = 0; rock = 0; mode = 'follow'; modeTimer = 1.2; sideSign = 1;
    mesh.position.copy(pos);
    shadow.position.set(pos.x, 0.01, pos.z);
  }

  function update(dt, player, camera, elapsed) {
    modeTimer -= dt;
    if (modeTimer <= 0) pickMode();

    // Desired target around player (free but within radius)
    const toPlayer = _scratchA.subVectors(player.pos, pos);
    const distToPlayer = toPlayer.length();

    // hard leash
    const maxDist = 6.0;
    const minDist = 1.15; // avoid overlapping player
    let tx = pos.x, tz = pos.z;
    const heading = player.heading || 0;
    const hx = Math.sin(heading), hz = Math.cos(heading);
    const rx = Math.cos(heading), rz = -Math.sin(heading); // right

    if (distToPlayer > maxDist) {
      mode = 'follow';
      modeTimer = 0.6;
    }

    if (mode === 'follow') {
      tx = player.pos.x + hx * 2.2;
      tz = player.pos.z + hz * 2.2;
    } else if (mode === 'ahead') {
      tx = player.pos.x - hx * 1.8 + rx * sideSign * 0.6;
      tz = player.pos.z - hz * 1.8 + rz * sideSign * 0.6;
    } else if (mode === 'side') {
      tx = player.pos.x + rx * sideSign * 2.2 + hx * 0.6;
      tz = player.pos.z + rz * sideSign * 2.2 + hz * 0.6;
    } else if (mode === 'chew') {
      tx = pos.x; tz = pos.z; // stay
    } else if (mode === 'jump') {
      tx = player.pos.x + hx * 1.8;
      tz = player.pos.z + hz * 1.8;
    }

    // keep target within radius of player
    const dxp = tx - player.pos.x;
    const dzp = tz - player.pos.z;
    const d = Math.hypot(dxp, dzp) || 1;
    if (d > maxDist - 0.2) { tx = player.pos.x + (dxp / d) * (maxDist - 0.2); tz = player.pos.z + (dzp / d) * (maxDist - 0.2); }

    // avoid getting too close to player
    const nearDx = tx - player.pos.x, nearDz = tz - player.pos.z;
    const nearD = Math.hypot(nearDx, nearDz) || 1;
    if (nearD < minDist) { tx = player.pos.x + (nearDx / nearD) * minDist; tz = player.pos.z + (nearDz / nearD) * minDist; }

    target.set(tx, player.pos.y, tz);

    // movement
    const toTarget = _scratchB.subVectors(target, pos);
    toTarget.y = 0;
    const distToTarget = toTarget.length();
    const playerSpeed = Math.hypot(player.vel.x, player.vel.z);
    let moveSpeed = 0;
    const shouldMove = mode !== 'chew' && distToTarget > 0.12;
    if (shouldMove) {
      const urgency = distToPlayer > 4.5 ? 1.8 : distToPlayer > 3.0 ? 1.2 : 0.9;
      moveSpeed = clamp(distToTarget * 1.8, 0.8, 4.2) * urgency;
      if (mode === 'ahead') moveSpeed = Math.max(moveSpeed, 2.2);
      if (playerSpeed < 0.2 && mode === 'follow') moveSpeed = Math.min(moveSpeed, 1.2);
      toTarget.normalize();
      pos.x += toTarget.x * moveSpeed * dt;
      pos.z += toTarget.z * moveSpeed * dt;
      vel.x = toTarget.x * moveSpeed;
      vel.z = toTarget.z * moveSpeed;
    } else {
      vel.x = damp(vel.x, 0, 8, dt);
      vel.z = damp(vel.z, 0, 8, dt);
    }

    // ground / jump
    pos.y = damp(pos.y, player.pos.y, 6.0, dt);
    if (jumpTimer > 0) {
      jumpTimer -= dt;
      jumpVy -= 10 * dt;
      airY = Math.max(0, airY + jumpVy * dt);
      if (airY <= 0 && jumpVy < 0) { airY = 0; jumpVy = 0; jumpTimer = 0; if (mode === 'jump') { mode = 'follow'; modeTimer = rand(0.8, 1.6); } }
    } else {
      airY = damp(airY, 0, 10, dt);
    }

    // direction for frames based on Rashida own movement
    const mvx = vel.x; const mvz = vel.z;
    const moving = Math.hypot(mvx, mvz) > 0.15;
    const toCamX = camera.position.x - pos.x;
    const toCamZ = camera.position.z - pos.z;
    const camLen = Math.hypot(toCamX, toCamZ) || 1;
    const camDirX = toCamX / camLen; const camDirZ = toCamZ / camLen; // toward camera
    const awayFromCam = -(mvx * camDirX + mvz * camDirZ); // positive = moving away from camera
    const sideDot = mvx * (-camDirZ) + mvz * (camDirX); // right relative to camera

    // choose frame
    if (airY > 0.05 || jumpTimer > 0.1) {
      setTex(textures[JUMP]);
    } else if (!moving) {
      idleTimer += dt;
      if (mode === 'chew' || idleTimer > 1.2) {
        idleSwitch += dt;
        const useSit = (Math.floor(idleSwitch / 3.5) % 2) === 1;
        setTex(textures[useSit ? SIT : CHEW]);
      } else {
        setTex(textures[LOOKBACK]);
      }
      walkClock = 0; backClock = 0;
    } else if (Math.abs(sideDot) > Math.abs(awayFromCam) * 1.15 && Math.abs(sideDot) > 0.05) {
      // sideways
      setTex(textures[sideDot > 0 ? SIDE_RIGHT : SIDE_LEFT]);
      walkClock = 0; backClock = 0;
      idleTimer = 0;
    } else if (awayFromCam > 0.02) {
      // moving away from camera: backwalk frames
      backClock += dt;
      const frameDur = 1 / 5;
      while (backClock >= frameDur) { backClock -= frameDur; backFrame = (backFrame + 1) % backwalk.length; }
      setTex(backwalk[backFrame]);
      walkClock = 0; idleTimer = 0;
    } else {
      // moving toward camera: front walk frames
      walkClock += dt;
      const frameDur = 1 / 5;
      while (walkClock >= frameDur) { walkClock -= frameDur; walkFrame = (walkFrame + 1) % WALK_FRONT.length; }
      setTex(textures[WALK_FRONT[walkFrame]]);
      backClock = 0; idleTimer = 0;
    }

    // comedic motion
    if (moving && airY <= 0.05) {
      bob = Math.sin(elapsed * 8.5) * 0.035;
      rock = Math.sin(elapsed * 4.6) * 0.06;
    } else {
      bob = damp(bob, 0, 6, dt);
      rock = damp(rock, 0, 6, dt);
    }

    mesh.position.set(pos.x, pos.y + airY + Math.max(0, bob), pos.z);
    shadow.position.set(pos.x, player.pos.y + 0.01, pos.z);
    shadow.material.opacity = airY > 0.05 ? 0.10 : 0.18;
    shadow.scale.setScalar(airY > 0.05 ? 0.85 : 1);

    // billboard
    mesh.position.y = pos.y + airY + Math.max(0, bob);
    mesh.quaternion.identity();
    mesh.lookAt(camera.position.x, mesh.position.y + height * 0.45, camera.position.z);
    mesh.rotateZ(rock);
  }

  function dispose() {
    scene.remove(mesh); scene.remove(shadow);
    geo.dispose(); mat.dispose(); shadowGeo.dispose(); shadowMat.dispose();
    textures.forEach((t) => t.dispose());
    backwalk.forEach((t) => t.dispose());
  }

  return { mesh, shadow, reset, update, dispose };
}
