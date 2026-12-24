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

// Bakkar runs at 7.8 m/s. Rashida's fastest catch-up trot stays below that,
// so she never truly outruns him; she catches up when he slows/stops or pops
// back into view on the other side while off-screen.
const RASHIDA_TOP_SPEED = 7.1;
const TROT_SPEED = 4.6;
const CATCHUP_SPEED = 5.6;
// When Bakkar calls her, she sprints back along the ground until she reaches
// his side; faster than Bakkar so she truly catches up even while he runs.
const RETURN_SPEED = 10.8;
const RETURN_STOP_DIST = 2.1;

function damp(a, b, lambda, dt) { return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt)); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function rand(min, max) { return min + Math.random() * (max - min); }

export function createRashida(scene, baseUrl) {
  const loader = new THREE.TextureLoader();
  const textures = new Array(FRAME_NAMES.length).fill(null);
  const backwalk = new Array(12).fill(null);
  let texturesLoaded = false;
  let texturesLoading = false;
  function ensureTextures() {
    if (texturesLoaded || texturesLoading) return;
    texturesLoading = true;
    for (let i = 0; i < FRAME_NAMES.length; i++) {
      const t = loader.load(baseUrl + 'rashida/' + FRAME_NAMES[i]);
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      textures[i] = t;
    }
    for (let i = 0; i < 12; i++) {
      const n = String(i + 1).padStart(2, '0');
      const t = loader.load(baseUrl + 'rashida-backwalk/rashida_backwalk_' + n + '.png');
      t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      backwalk[i] = t;
    }
    texturesLoaded = true;
  }

  const height = 2.05 * 0.60;
  const width = height;
  const geo = new THREE.PlaneGeometry(width, height);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    map: null,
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
  const _scratchC = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();
  const pos = new THREE.Vector3(0, 0, 2.5);
  const vel = new THREE.Vector3();
  const target = new THREE.Vector3(0, 0, 2.5);

  let walkClock = 0;
  let walkFrame = 0;
  let backClock = 0;
  let backFrame = 0;
  let idleTimer = 0;
  let idleSwitch = 0;
  let hopTimer = 0;
  let hopVy = 0;
  let airY = 0;
  let hopCooldown = 2.4;
  let bob = 0;
  let rock = 0;

  let mode = 'behind'; // behind | ahead | orbit | chew
  let lastMode = 'orbit';
  let modeTimer = 1.4;
  let returning = false;
  let targetFwd = -2.2;
  let targetSide = 0.7;
  let orbitAngle = 0;
  let orbitDir = 1;
  let orbitRadius = 2.7;
  let orbitSpeed = 1.1;

  function setTex(t) { if (mat.map !== t) { const first = !mat.map; mat.map = t; if (first) mat.needsUpdate = true; } }

  function startHop(vy = 3.1) {
    if (airY > 0.02) return;
    airY = 0.001;
    hopVy = vy;
    hopTimer = 0.7;
  }

  function isOnScreen(x, y, z, camera) {
    if (!camera) return true;
    _scratchC.set(x, y + 0.45, z);
    camera.getWorldDirection(_camFwd);
    const facing = (_scratchC.x - camera.position.x) * _camFwd.x
      + (_scratchC.y - camera.position.y) * _camFwd.y
      + (_scratchC.z - camera.position.z) * _camFwd.z;
    if (facing <= 0.2) return false;
    _scratchC.project(camera);
    return _scratchC.z > -1 && _scratchC.z < 1 && Math.abs(_scratchC.x) < 1.15 && Math.abs(_scratchC.y) < 1.2;
  }

  function chooseMode(player, playerSpeed, distToPlayer) {
    if (distToPlayer > 8.2) {
      mode = 'behind';
      lastMode = mode;
      targetFwd = -2.0;
      targetSide = rand(-0.7, 0.7);
      modeTimer = 0.9;
      return;
    }
    const fast = playerSpeed > 3.0;
    const roll = Math.random();
    let next;
    if (fast) {
      if (roll < 0.40) next = 'behind';
      else if (roll < 0.64) next = 'ahead';
      else if (roll < 0.88) next = 'orbit';
      else next = distToPlayer < 4.2 ? 'chew' : 'behind';
    } else {
      // Bakkar is paused / walking: roam freely around him, front and back.
      if (roll < 0.30) next = 'ahead';
      else if (roll < 0.58) next = 'behind';
      else if (roll < 0.86) next = 'orbit';
      else next = 'chew';
    }
    if (next === lastMode && (next === 'ahead' || next === 'behind')) {
      next = next === 'ahead' ? 'behind' : 'ahead';
    }
    if (next === 'chew' && distToPlayer > 4.5) next = 'behind';
    mode = next;
    lastMode = next;

    if (mode === 'orbit') {
      orbitDir = Math.random() < 0.5 ? -1 : 1;
      orbitAngle = Math.atan2(pos.z - player.pos.z, pos.x - player.pos.x);
      orbitRadius = rand(2.3, 3.1);
      orbitSpeed = rand(0.9, 1.35);
      modeTimer = rand(1.7, 2.8);
    } else if (mode === 'chew') {
      modeTimer = rand(0.75, 1.5);
    } else if (mode === 'ahead') {
      targetFwd = rand(2.0, 3.1);
      targetSide = rand(-1.0, 1.0);
      modeTimer = rand(1.4, 2.3);
    } else {
      // Keep her close behind and off to one side so she stays readable on
      // screen instead of sliding under the follow camera.
      targetFwd = -rand(1.4, 2.2);
      targetSide = (Math.random() < 0.5 ? -1 : 1) * rand(1.15, 1.95);
      modeTimer = rand(1.3, 2.2);
    }
  }

  function recall() {
    // No teleport and no sky-drop: just switch her into sprint-home mode and
    // let update() run her back along the ground to Bakkar's side.
    returning = true;
    airY = 0;
    hopVy = 0;
    hopTimer = 0;
    hopCooldown = 1.4;
    mode = 'behind';
    lastMode = 'behind';
    modeTimer = 1.4;
  }

  function reset(x, y, z, heading = 0) {
    ensureTextures();
    if (!mat.map && backwalk[0]) mat.map = backwalk[0];
    const fx = -Math.sin(heading), fz = -Math.cos(heading);
    const rx = -fz, rz = fx;
    // Start just behind and to the left of Bakkar, inside the opening frame.
    pos.set(x - rx * 1.55 - fx * 1.35, y, z - rz * 1.55 - fz * 1.35);
    vel.set(0, 0, 0);
    target.copy(pos);
    walkClock = 0; walkFrame = 0; backClock = 0; backFrame = 0;
    idleTimer = 0; idleSwitch = 0; hopTimer = 0; hopVy = 0; airY = 0; hopCooldown = 2.4;
    bob = 0; rock = 0;
    mode = 'behind'; lastMode = 'orbit'; modeTimer = 1.4;
    returning = false;
    targetFwd = -2.2; targetSide = 0.7;
    orbitAngle = Math.atan2(pos.z - z, pos.x - x);
    orbitDir = 1; orbitRadius = 2.7; orbitSpeed = 1.1;
    mesh.scale.setScalar(1);
    mesh.position.copy(pos);
    shadow.position.set(pos.x, y + 0.01, pos.z);
    shadow.scale.setScalar(1);
  }

  function update(dt, player, camera, elapsed) {
    ensureTextures();
    const heading = player.heading || 0;
    const fx = -Math.sin(heading), fz = -Math.cos(heading); // player's forward
    const rx = -fz, rz = fx; // player's right
    const playerSpeed = Math.hypot(player.vel.x, player.vel.z);

    let dx = pos.x - player.pos.x;
    let dz = pos.z - player.pos.z;
    let distToPlayer = Math.hypot(dx, dz);

    if (!returning) {
      modeTimer -= dt;
      if (modeTimer <= 0) chooseMode(player, playerSpeed, distToPlayer);
    }

    let tx = pos.x;
    let tz = pos.z;
    if (returning) {
      // Sprint straight back to Bakkar along the ground.
      tx = player.pos.x;
      tz = player.pos.z;
    } else {
      if (mode === 'ahead' || mode === 'behind') {
        tx = player.pos.x + fx * targetFwd + rx * targetSide;
        tz = player.pos.z + fz * targetFwd + rz * targetSide;
      } else if (mode === 'orbit') {
        orbitAngle += orbitDir * orbitSpeed * dt;
        tx = player.pos.x + Math.cos(orbitAngle) * orbitRadius;
        tz = player.pos.z + Math.sin(orbitAngle) * orbitRadius;
      }

      // Keep her wandering within a generous radius, never inside Bakkar's feet.
      const tdx = tx - player.pos.x;
      const tdz = tz - player.pos.z;
      const td = Math.hypot(tdx, tdz) || 1;
      const maxT = 5.4;
      const minT = 1.35;
      if (td > maxT) {
        tx = player.pos.x + (tdx / td) * maxT;
        tz = player.pos.z + (tdz / td) * maxT;
      } else if (td < minT) {
        tx = player.pos.x + (tdx / td) * minT;
        tz = player.pos.z + (tdz / td) * minT;
      }
    }
    target.set(tx, player.pos.y, tz);

    const toTx = target.x - pos.x;
    const toTz = target.z - pos.z;
    const distToTarget = Math.hypot(toTx, toTz);
    const maxSpeed = returning ? RETURN_SPEED
      : distToPlayer > 6.4 ? RASHIDA_TOP_SPEED : distToPlayer > 4.4 ? CATCHUP_SPEED : TROT_SPEED;

    let desiredVx = 0;
    let desiredVz = 0;
    if (returning) {
      if (distToPlayer > 0.001) {
        const sp = clamp(distToPlayer * 3.2, 2.2, RETURN_SPEED);
        desiredVx = (-dx / distToPlayer) * sp;
        desiredVz = (-dz / distToPlayer) * sp;
      }
    } else if (mode !== 'chew' && distToTarget > 0.18) {
      const sp = clamp(distToTarget * 1.45 + 0.5, 0.55, maxSpeed);
      desiredVx = (toTx / distToTarget) * sp;
      desiredVz = (toTz / distToTarget) * sp;
    }
    vel.x = damp(vel.x, desiredVx, returning ? 12.0 : 7.0, dt);
    vel.z = damp(vel.z, desiredVz, returning ? 12.0 : 7.0, dt);
    const spNow = Math.hypot(vel.x, vel.z);
    const topSpeed = returning ? RETURN_SPEED : RASHIDA_TOP_SPEED;
    if (spNow > topSpeed) {
      const k = topSpeed / spNow;
      vel.x *= k;
      vel.z *= k;
    }
    if (dt > 0) {
      pos.x += vel.x * dt;
      pos.z += vel.z * dt;
    }

    // Soft separation so she brushes around Bakkar instead of sitting on him.
    dx = pos.x - player.pos.x;
    dz = pos.z - player.pos.z;
    distToPlayer = Math.hypot(dx, dz);
    if (returning && distToPlayer <= RETURN_STOP_DIST) {
      // Reached Bakkar's side: settle into a normal flanking walk beside him.
      returning = false;
      mode = 'behind';
      lastMode = 'behind';
      targetFwd = -1.8;
      targetSide = (dx * rx + dz * rz) >= 0 ? 1.5 : -1.5;
      modeTimer = rand(1.2, 1.8);
    }
    const minGap = 1.05;
    if (distToPlayer < minGap && distToPlayer > 0.001) {
      const push = minGap - distToPlayer;
      pos.x += (dx / distToPlayer) * push;
      pos.z += (dz / distToPlayer) * push;
    }

    pos.y = damp(pos.y, player.pos.y, 7.0, dt);

    // Comedic little hops while trotting (never while sprinting home).
    if (returning) {
      airY = 0;
      hopVy = 0;
      hopTimer = 0;
    } else {
      if (hopTimer > 0 || airY > 0) {
        hopVy -= 11.5 * dt;
        airY += hopVy * dt;
        if (airY <= 0 && hopVy < 0) {
          airY = 0;
          hopVy = 0;
          hopTimer = 0;
        }
      }
      hopCooldown -= dt;
      const movingNow = spNow > 0.35;
      if (hopCooldown <= 0 && movingNow && mode !== 'chew' && airY <= 0.02) {
        startHop(rand(2.8, 3.4));
        hopCooldown = rand(2.4, 5.2);
      }
    }

    // Choose sprite frame from her own motion relative to the camera.
    const mvx = vel.x;
    const mvz = vel.z;
    const moving = spNow > 0.25;
    const toCamX = camera.position.x - pos.x;
    const toCamZ = camera.position.z - pos.z;
    const camLen = Math.hypot(toCamX, toCamZ) || 1;
    const camDirX = toCamX / camLen;
    const camDirZ = toCamZ / camLen;
    const awayFromCam = -(mvx * camDirX + mvz * camDirZ);
    const sideDot = mvx * (-camDirZ) + mvz * camDirX;

    if (airY > 0.04) {
      setTex(textures[JUMP]);
      walkClock = 0; backClock = 0;
    } else if (!moving) {
      idleTimer += dt;
      idleSwitch += dt;
      if (mode === 'chew') {
        const useSit = (Math.floor(idleSwitch / 1.15) % 2) === 1;
        setTex(textures[useSit ? SIT : CHEW]);
      } else if (idleTimer > 0.45) {
        setTex(textures[Math.floor(idleSwitch / 1.4) % 2 ? CHEW : LOOKBACK]);
      } else {
        setTex(textures[LOOKBACK]);
      }
      walkClock = 0; backClock = 0;
    } else if (Math.abs(sideDot) > Math.abs(awayFromCam) * 1.15 && Math.abs(sideDot) > 0.05) {
      setTex(textures[sideDot > 0 ? SIDE_RIGHT : SIDE_LEFT]);
      walkClock = 0; backClock = 0; idleTimer = 0; idleSwitch = 0;
    } else if (awayFromCam > 0.02) {
      backClock += dt;
      const frameDur = 1 / 7.5;
      while (backClock >= frameDur) { backClock -= frameDur; backFrame = (backFrame + 1) % backwalk.length; }
      setTex(backwalk[backFrame]);
      walkClock = 0; idleTimer = 0; idleSwitch = 0;
    } else {
      walkClock += dt;
      const frameDur = 1 / 6.5;
      while (walkClock >= frameDur) { walkClock -= frameDur; walkFrame = (walkFrame + 1) % WALK_FRONT.length; }
      setTex(textures[WALK_FRONT[walkFrame]]);
      backClock = 0; idleTimer = 0; idleSwitch = 0;
    }

    // Comedic motion: bouncy trot, wobbly rock, bouncy jump, idle wiggle.
    if (airY > 0.04) {
      bob = 0;
      rock = Math.sin(elapsed * 9) * 0.12;
    } else if (moving) {
      bob = Math.abs(Math.sin(elapsed * 8.8)) * 0.075;
      rock = Math.sin(elapsed * 4.8) * 0.085;
    } else {
      bob = Math.max(0, Math.sin(elapsed * 2.2)) * 0.012;
      rock = Math.sin(elapsed * 1.6) * 0.03;
    }

    mesh.position.set(pos.x, pos.y + airY + bob, pos.z);
    const puff = airY > 0.04 ? 1.05 : 1 + Math.sin(elapsed * (moving ? 9 : 2.2)) * 0.015;
    mesh.scale.setScalar(puff);
    shadow.position.set(pos.x, player.pos.y + 0.01, pos.z);
    shadow.material.opacity = airY > 0.04 ? 0.10 : 0.18;
    shadow.scale.setScalar(airY > 0.04 ? 0.82 : 1);

    // Billboard toward the camera, plus the comedic rock.
    mesh.quaternion.identity();
    mesh.lookAt(camera.position.x, mesh.position.y + height * 0.45, camera.position.z);
    mesh.rotateZ(rock);
  }

  function dispose() {
    scene.remove(mesh); scene.remove(shadow);
    geo.dispose(); mat.dispose(); shadowGeo.dispose(); shadowMat.dispose();
    textures.forEach((t) => { if (t) t.dispose(); });
    backwalk.forEach((t) => { if (t) t.dispose(); });
  }

  return { mesh, shadow, reset, update, recall, dispose, get returning() { return returning; } };
}
