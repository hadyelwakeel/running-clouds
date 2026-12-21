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

const WALK = [8, 9, 10, 11]; // 09-12
const CHEW = 13; // 14
const SIT = 14; // 15
const JUMP = 15; // 16
const LOOKBACK = 12; // 13

function damp(a, b, lambda, dt) {
  return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));
}

export function createRashida(scene, baseUrl) {
  const loader = new THREE.TextureLoader();
  const textures = FRAME_NAMES.map((name) => {
    const t = loader.load(baseUrl + name);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  });

  const height = 2.05 * 0.60;
  const width = height; // square frames
  const geo = new THREE.PlaneGeometry(width, height);
  geo.translate(0, height / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    map: textures[WALK[0]],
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

  // Simple shadow blob
  const shadowGeo = new THREE.CircleGeometry(height * 0.28, 18);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    toneMapped: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.01;
  shadow.renderOrder = 2;
  scene.add(shadow);

  const pos = new THREE.Vector3(0, 0, 2.5); // behind player start
  const vel = new THREE.Vector3();
  let yaw = 0;
  let walkClock = 0;
  let walkFrame = 0;
  let idleTimer = 0;
  let idleSwitch = 0;
  let jumpDelay = 0;
  let wasPlayerGrounded = true;
  let bob = 0;
  let rock = 0;

  function setFrame(idx) {
    if (mat.map !== textures[idx]) {
      mat.map = textures[idx];
      mat.needsUpdate = true;
    }
  }

  function reset(x, y, z, heading = 0) {
    pos.set(x + Math.sin(heading) * 2.5, y, z + Math.cos(heading) * 2.5);
    vel.set(0, 0, 0);
    yaw = heading;
    walkClock = 0;
    walkFrame = 0;
    idleTimer = 0;
    idleSwitch = 0;
    jumpDelay = 0;
    wasPlayerGrounded = true;
    bob = 0;
    rock = 0;
    mesh.position.copy(pos);
    shadow.position.set(pos.x, 0.01, pos.z);
  }

  function update(dt, player, camera, elapsed) {
    // Behind the boy relative to camera view (always stays behind his body on screen/world).
    const behindDist = 2.5;
    const camToPlayerX = player.pos.x - camera.position.x;
    const camToPlayerZ = player.pos.z - camera.position.z;
    const len = Math.hypot(camToPlayerX, camToPlayerZ) || 1;
    const bx = camToPlayerX / len;
    const bz = camToPlayerZ / len;
    const targetX = player.pos.x + bx * behindDist;
    const targetZ = player.pos.z + bz * behindDist;

    // delayed follow (slower/comedic, not glued)
    pos.x = damp(pos.x, targetX, 2.2, dt);
    pos.z = damp(pos.z, targetZ, 2.2, dt);

    // ground following: keep on local ground-ish by following player's y smoothly
    const targetY = player.pos.y;
    pos.y = damp(pos.y, targetY, 6.0, dt);

    // movement amount
    const dx = targetX - pos.x;
    const dz = targetZ - pos.z;
    const dist = Math.hypot(dx, dz);
    const speed = Math.hypot(player.vel.x, player.vel.z);
    const moving = speed > 0.35 || dist > 0.18;

    // face same direction as movement/player
    const faceAngle = Math.atan2(player.pos.x - pos.x, player.pos.z - pos.z);
    if (moving) yaw = dampAngle(yaw, player.heading, 5.5, dt);
    else yaw = dampAngle(yaw, faceAngle, 3.0, dt);

    // jump reaction: when player jumps (leaves ground), trigger delayed hop pose
    if (wasPlayerGrounded && !player.grounded) {
      jumpDelay = 0.18; // slight delay
    }
    wasPlayerGrounded = player.grounded;
    if (jumpDelay > 0) jumpDelay = Math.max(0, jumpDelay - dt);

    const jumping = jumpDelay > 0 || (!player.grounded && Math.abs(player.pos.y - pos.y) > 0.25);

    // choose frame
    if (jumping) {
      setFrame(JUMP);
      walkClock = 0;
    } else if (moving) {
      walkClock += dt;
      const frameDur = 1 / 4; // 4 fps
      while (walkClock >= frameDur) { walkClock -= frameDur; walkFrame = (walkFrame + 1) % WALK.length; }
      setFrame(WALK[walkFrame]);
      idleTimer = 0;
    } else {
      idleTimer += dt;
      if (idleTimer > 2.2) {
        idleSwitch += dt;
        const useSit = (Math.floor(idleSwitch / 3.5) % 2) === 1;
        setFrame(useSit ? SIT : CHEW);
      } else {
        setFrame(LOOKBACK);
      }
      walkClock = 0;
      walkFrame = 0;
    }

    // comedic rock/bob
    if (moving && !jumping) {
      bob = Math.sin(elapsed * 7.5) * 0.035;
      rock = Math.sin(elapsed * 4.2) * 0.06;
    } else {
      bob = damp(bob, 0, 6, dt);
      rock = damp(rock, 0, 6, dt);
    }

    mesh.position.set(pos.x, pos.y + Math.max(0, bob), pos.z);
    mesh.rotation.set(0, 0, rock);
    shadow.position.set(pos.x, (player.grounded ? player.pos.y : pos.y) + 0.01, pos.z);
    shadow.material.opacity = jumping ? 0.10 : 0.18;
    shadow.scale.setScalar(jumping ? 0.85 : 1);

    // billboard to camera
    mesh.quaternion.setFromEuler(new THREE.Euler(0, 0, rock));
    mesh.lookAt(camera.position.x, mesh.position.y + height * 0.45, camera.position.z);
    // reapply rock after lookAt
    mesh.rotateZ(rock);

    // face same movement side as player (mirror)
    const camRightX = Math.cos((camera.userData?.yaw) || 0);
    // approximate camera yaw from camera quaternion not stored; use look direction
    const toCamX = camera.position.x - mesh.position.x;
    const toCamZ = camera.position.z - mesh.position.z;
    const camYaw = Math.atan2(toCamX, toCamZ);
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);
    const moveRight = (player.vel.x * rightX + player.vel.z * rightZ);
    if (Math.abs(moveRight) > 0.12) mesh.scale.x = moveRight > 0 ? -1 : 1;
    else if (moving) mesh.scale.x = Math.sin(player.heading - camYaw) > 0 ? -1 : 1;
  }

  function dampAngle(a, b, lambda, dt) {
    const twoPi = Math.PI * 2;
    let diff = (b - a) % twoPi;
    if (diff > Math.PI) diff -= twoPi;
    if (diff < -Math.PI) diff += twoPi;
    return a + diff * (1 - Math.exp(-lambda * dt));
  }

  function dispose() {
    scene.remove(mesh);
    scene.remove(shadow);
    geo.dispose();
    mat.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    textures.forEach((t) => t.dispose());
  }

  return { mesh, shadow, reset, update, dispose, textures };
}
