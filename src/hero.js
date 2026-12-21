import * as THREE from 'three';

const HEROES = {
  girl: { name: 'Sofi', label: 'Sky Runner', tagline: 'Koala on board. Eyes on the horizon.', color: '#ffb38f' },
  bobo: { name: 'Bobo', label: 'Cloud Cruiser', tagline: 'Donut in hand. Zero fear.', color: '#ffd38f' },
  bakkar: { name: 'Bakkar', label: 'Desert Dash', tagline: 'Green cap. Big heart. Wild jumps.', color: '#8fd17a' },
};

const STATES = ['run', 'jump', 'collision', 'win', 'loss'];
const COLS = 4;
const ROWS = 2;
const FRAME_W = 1 / COLS;
const FRAME_H = 1 / ROWS;
const FRAME_COUNT = COLS * ROWS;

const RUN_FPS = 12;
const COLLISION_DURATION = 1.25;
const CELEBRATE_DURATION = 1.6;

// Shared scratch to avoid per-frame allocations.
const _lookTarget = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _planePos = new THREE.Vector3();

function frameOffset(index, out) {
  const i = ((index % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT;
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  // Default TextureLoader flipY=true: row 0 of the sheet is at the TOP of the image,
  // which maps to the TOP of the texture (high V). With repeat (0.25, 0.5), offset.y
  // is the bottom edge of the sampled window.
  out.x = col * FRAME_W;
  out.y = 1 - (row + 1) * FRAME_H;
  return out;
}

function loadTexture(loader, url) {
  return new Promise((resolve) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.repeat.set(FRAME_W, FRAME_H);
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => {
        // Resolve null so a missing sheet doesn't hard-crash the game.
        console.warn('[hero] failed to load', url);
        resolve(null);
      },
    );
  });
}

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => { console.warn('[hero] failed to load image', url); resolve(null); };
    img.src = url;
  });
}

const BAKKAR_FRAME_URLS = {
  jump_01: '/actors/bakkar/jump/jump_01_crouch.png',
  jump_02: '/actors/bakkar/jump/jump_02_takeoff.png',
  jump_03: '/actors/bakkar/jump/jump_03_rise.png',
  jump_04: '/actors/bakkar/jump/jump_04_apex.png',
  jump_05: '/actors/bakkar/jump/jump_05_descend.png',
  jump_06: '/actors/bakkar/jump/jump_06_land.png',
  fall_01: '/actors/bakkar/fall/fall_01_stumble.png',
  fall_02: '/actors/bakkar/fall/fall_02_airborne.png',
  fall_03: '/actors/bakkar/fall/fall_03_ground_birds.png',
  fall_04: '/actors/bakkar/fall/fall_04_situp_birds.png',
  back: '/actors/bakkar/views/view_back.png',
  front: '/actors/bakkar/views/view_front.png',
};

const BAKKAR_SHEETS = {
  // Approximate run cycle from available jump frames (no dedicated run sheet in pack).
  run: ['jump_06', 'jump_06', 'jump_02', 'jump_02', 'jump_06', 'jump_06', 'jump_01', 'jump_01'],
  // idle=0, takeoff=1, rise=2, rise2=3, apex=4, descent=5, land=6, recover=7
  jump: ['jump_06', 'jump_02', 'jump_03', 'jump_03', 'jump_04', 'jump_05', 'jump_06', 'jump_01'],
  collision: ['fall_01', 'fall_02', 'fall_03', 'fall_04', 'fall_03', 'fall_04', 'fall_04', 'fall_04'],
  win: ['jump_01', 'jump_02', 'jump_03', 'jump_04', 'jump_04', 'jump_03', 'jump_04', 'jump_04'],
  loss: ['fall_01', 'fall_02', 'fall_03', 'fall_04', 'fall_04', 'fall_04', 'fall_04', 'fall_04'],
};

async function buildBakkarSheetTexture(state) {
  const keys = BAKKAR_SHEETS[state] || BAKKAR_SHEETS.jump;
  const unique = [...new Set(keys)];
  const images = await Promise.all(unique.map((k) => loadImage(BAKKAR_FRAME_URLS[k])));
  const map = new Map();
  unique.forEach((k, i) => map.set(k, images[i]));

  const cellW = 384;
  const cellH = 512;
  const canvas = document.createElement('canvas');
  canvas.width = cellW * COLS;
  canvas.height = cellH * ROWS;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < FRAME_COUNT; i++) {
    const key = keys[i % keys.length];
    const img = map.get(key);
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const dx = col * cellW;
    const dy = row * cellH;
    if (!img) continue;
    // Source is 1024x1024, ground near bottom (y=990). Fit into 384x512 with feet near bottom.
    const scale = cellH / 1024;
    const dw = 1024 * scale;
    const dh = 1024 * scale;
    const ox = dx + (cellW - dw) / 2;
    const oy = dy + (cellH - dh); // align bottom
    ctx.drawImage(img, ox, oy, dw, dh);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.repeat.set(FRAME_W, FRAME_H);
  tex.needsUpdate = true;
  return tex;
}

export function createHero(initialId = 'girl') {
  const root = new THREE.Group();
  root.name = 'hero-root';

  // Display height in world units. 2.0 fits the existing camera focus (pos.y+1.25)
  // and collision body while keeping the character readable.
  const DISPLAY_HEIGHT = 2.05;
  const DISPLAY_WIDTH = DISPLAY_HEIGHT * (3 / 4);

  const geometry = new THREE.PlaneGeometry(DISPLAY_WIDTH, DISPLAY_HEIGHT);
  // Anchor geometry so its origin is at the bottom-center (feet).
  geometry.translate(0, DISPLAY_HEIGHT / 2, 0);

  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    side: THREE.FrontSide,
    visible: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'hero-billboard';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 10;
  mesh.visible = false; // shown once a texture is ready
  root.add(mesh);

  // Soft contact shadow at feet (helps grounding, cheap).
  const shadowGeo = new THREE.CircleGeometry(0.42, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0a1426,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    toneMapped: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.01;
  shadow.renderOrder = 2;
  root.add(shadow);

  const loader = new THREE.TextureLoader();
  const textureCache = new Map(); // key: `${hero}:${state}` -> Texture
  const pending = new Map(); // key -> Promise

  let heroId = HEROES[initialId] ? initialId : 'girl';
  let mode = 'idle'; // idle | run | jump | collision | win | loss
  let frameIndex = 0;
  let frameClock = 0;
  let animTime = 0;
  let animDuration = 0;
  let locked = false; // collision/win/loss lock
  let onAnimEnd = null;
  let currentSheet = 'jump';
  let visible = true;

  function textureKey(id, state) {
    return `${id}:${state}`;
  }

  function sheetUrl(id, state) {
    return `/actors/${id}-${state}.png`;
  }

  function ensureTexture(id, state) {
    const key = textureKey(id, state);
    if (textureCache.has(key)) return Promise.resolve(textureCache.get(key));
    if (pending.has(key)) return pending.get(key);
    const p = (id === 'bakkar'
      ? buildBakkarSheetTexture(state)
      : loadTexture(loader, sheetUrl(id, state))
    ).then((tex) => {
      pending.delete(key);
      if (tex) textureCache.set(key, tex);
      return tex;
    }).catch((err) => {
      pending.delete(key);
      console.warn('[hero] texture build failed', id, state, err);
      return null;
    });
    pending.set(key, p);
    return p;
  }

  function preloadHero(id) {
    const hid = HEROES[id] ? id : 'girl';
    return Promise.all(STATES.map((s) => ensureTexture(hid, s)));
  }

  function getTexture(id, state) {
    return textureCache.get(textureKey(id, state)) || null;
  }

  function applyFrame(index) {
    frameIndex = ((index % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT;
    frameOffset(frameIndex, material.map ? material.map.offset : _scratchOffset);
    if (material.map) {
      frameOffset(frameIndex, material.map.offset);
    }
  }

  const _scratchOffset = new THREE.Vector2();

  function setSheet(state, index = 0) {
    const next = getTexture(heroId, state) || getTexture(heroId, 'jump') || getTexture(heroId, 'run');
    if (next) {
      if (material.map !== next) {
        material.map = next;
        material.needsUpdate = true;
      }
      next.repeat.set(FRAME_W, FRAME_H);
      mesh.visible = visible;
    }
    currentSheet = state;
    applyFrame(index);
  }

  function resetAnim() {
    frameClock = 0;
    animTime = 0;
  }

  function play(modeName, opts = {}) {
    const next = modeName;
    // Don't interrupt a locked anim unless forced.
    if (locked && !opts.force) return;
    if (mode === next && !opts.force && !opts.restart) return;

    mode = next;
    locked = false;
    onAnimEnd = opts.onEnd || null;
    resetAnim();

    switch (mode) {
      case 'idle':
        setSheet('jump', 0);
        break;
      case 'run':
        setSheet('run', 0);
        break;
      case 'jump':
        // Jump is driven by physics state via update(); start at takeoff pose 1.
        setSheet('jump', 1);
        break;
      case 'collision':
        locked = true;
        animDuration = COLLISION_DURATION;
        setSheet('collision', 0);
        break;
      case 'win':
        locked = true;
        animDuration = CELEBRATE_DURATION;
        setSheet('win', 0);
        break;
      case 'loss':
        locked = true;
        animDuration = CELEBRATE_DURATION;
        setSheet('loss', 0);
        break;
      default:
        setSheet('jump', 0);
        break;
    }
  }

  function setHero(id) {
    if (!HEROES[id]) return;
    if (heroId === id) return;
    heroId = id;
    // Re-apply current visual on new hero sheets.
    const m = mode;
    mode = '__reset__';
    locked = false;
    play(m === '__reset__' ? 'idle' : m, { force: true, restart: true });
  }

  function getHero() {
    return heroId;
  }

  function getHeroDef() {
    return HEROES[heroId];
  }

  function isLocked() {
    return locked;
  }

  function setVisible(v) {
    visible = !!v;
    mesh.visible = visible;
    shadow.visible = visible;
  }

  function setFacing(sign) {
    // Horizontal mirror only. sign >= 0 = default, sign < 0 = mirrored.
    const s = sign < 0 ? -1 : 1;
    mesh.scale.x = s;
  }

  /**
   * Drive the hero animation.
   * @param {number} dt
   * @param {{ speed:number, grounded:boolean, vy:number, state?:string }} state
   * @param {THREE.Camera} camera
   */
  function update(dt, state, camera) {
    // Billboard: face the camera around Y only (cylindrical) so the feet stay planted.
    if (camera) {
      mesh.getWorldPosition(_planePos);
      _camDir.copy(camera.position).sub(_planePos);
      _camDir.y = 0;
      if (_camDir.lengthSq() > 0.0001) {
        mesh.rotation.y = Math.atan2(_camDir.x, _camDir.z);
      }
    }

    // Subtle squash on landing is handled by game; keep scale stable.
    // (No per-frame allocations here.)

    if (locked) {
      animTime += dt;
      const t = Math.min(1, animTime / Math.max(0.001, animDuration));
      // Map t to frames 0..7 across the duration, hold last frame.
      const frame = Math.min(FRAME_COUNT - 1, Math.floor(t * FRAME_COUNT));
      applyFrame(frame);
      if (t >= 1 && onAnimEnd) {
        const cb = onAnimEnd;
        onAnimEnd = null;
        // keep locked so we hold pose 7; caller may force next anim.
        cb();
      }
      return;
    }

    const frontView = !!state.frontView;

    // Gameplay-driven modes.
    if (mode === 'jump') {
      if (frontView) {
        // No front-facing jump sheet; use win pose 0 as a readable front pose.
        if (currentSheet !== 'win' || frameIndex !== 0) setSheet('win', 0);
        return;
      }
      // Poses 1-3 takeoff/ascent, 4 near apex, 5 descent, 6-7 ground contact/recovery.
      const vy = state.vy || 0;
      const grounded = !!state.grounded;
      let pose;
      if (grounded) {
        const speed = state.speed || 0;
        pose = speed > 0.6 ? 7 : 6;
      } else if (vy > 3.2) {
        pose = 1;
      } else if (vy > 1.2) {
        pose = 2;
      } else if (vy > 0.2) {
        pose = 3;
      } else if (vy > -1.4) {
        pose = 4;
      } else {
        pose = 5;
      }
      if (currentSheet !== 'jump') setSheet('jump', pose);
      else applyFrame(pose);
      return;
    }

    if (mode === 'run') {
      if (frontView) {
        // No front-facing run sheet; use win frames as a lively front-facing fallback.
        if (currentSheet !== 'win') { setSheet('win', 0); frameClock = 0; }
        frameClock += dt;
        const frameDur = 1 / 8;
        while (frameClock >= frameDur) {
          frameClock -= frameDur;
          applyFrame((frameIndex + 1) % FRAME_COUNT);
        }
        return;
      }
      if (currentSheet !== 'run') setSheet('run', 0);
      frameClock += dt;
      const frameDur = 1 / RUN_FPS;
      while (frameClock >= frameDur) {
        frameClock -= frameDur;
        applyFrame((frameIndex + 1) % FRAME_COUNT);
      }
      return;
    }

    // idle
    if (frontView) {
      if (currentSheet !== 'win' || frameIndex !== 0) setSheet('win', 0);
      return;
    }
    if (currentSheet !== 'jump' || frameIndex !== 0) {
      setSheet('jump', 0);
    }
  }

  function reset() {
    locked = false;
    onAnimEnd = null;
    mode = 'idle';
    resetAnim();
    setSheet('jump', 0);
    mesh.visible = true;
    shadow.visible = true;
    visible = true;
    mesh.rotation.set(0, 0, 0);
    mesh.scale.x = 1;
    root.rotation.set(0, 0, 0);
    root.position.set(0, 0, 0);
  }

  // Initial sheet.
  setSheet('jump', 0);

  return {
    group: root,
    mesh,
    material,
    preloadHero,
    ensureTexture,
    setHero,
    getHero,
    getHeroDef,
    play,
    update,
    reset,
    setVisible,
    setFacing,
    isLocked,
    get mode() {
      return mode;
    },
    get heroId() {
      return heroId;
    },
    HEROES,
  };
}

export function getHeroDefs() {
  return HEROES;
}
