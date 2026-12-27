import * as THREE from 'three';
import { createBakkarRun } from './BakkarRun.mjs';
import { loadMagnificHero, createMagnificHeroInstance, disposeMagnificHero } from './Bakkar3D.js';

const HEROES = {
  girl: { name: 'Sofi', label: 'Sky Runner', tagline: 'Koala on board. Eyes on the horizon.', color: '#ffb38f' },
  bobo: { name: 'Bobo', label: 'Cloud Cruiser', tagline: 'Donut in hand. Zero fear.', color: '#ffd38f' },
  bakkar: { name: 'Bakkar', label: 'Desert Dash', tagline: 'Green cap. Big heart. Wild jumps.', color: '#8fd17a' },
  mazin: { name: 'Mazin', label: 'Street Runner', tagline: 'Fast feet. No goat needed.', color: '#7ec8ff' },
  hady: { name: 'Hady', label: 'New Runner', tagline: 'Ready to run.', color: '#9ad1ff' },
  trikos: { name: 'Trikos', label: 'Street Runner', tagline: 'Ready to run.', color: '#8fd1ff' },
};

const STATES = ['run', 'jump', 'collision', 'win', 'loss'];
const COLS = 4;
const ROWS = 2;
const FRAME_W = 1 / COLS;
const FRAME_H = 1 / ROWS;
const FRAME_COUNT = COLS * ROWS;

const RUN_FPS = 12;
const COLLISION_DURATION = 1.25;
const CELEBRATE_DURATION = 1.8;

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

// Bakkar uses the same 4x2 sheets as other heroes, plus optional directional sheets.
const BAKKAR_EXTRA_SHEETS = ['run-front', 'run-right', 'jump-front', 'turn'];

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

  // Magnific textured 3D hero (Run/Idle/Jump/Hit) for running maps (never Nile).
  const MAGNIFIC_HEROES = new Set(['bakkar', 'girl', 'bobo', 'mazin', 'hady', 'trikos']);
  async function ensureHero3D(id = heroId) {
    if (!MAGNIFIC_HEROES.has(id)) return;
    if (hero3d && hero3dId === id) return;
    if (hero3dLoading === id) return;
    hero3dLoading = id;
    try {
      await loadMagnificHero(id, '/assets/');
      // Only apply if still relevant (hero may have changed during load).
      if (heroId !== id) return;
      if (hero3d) { root.remove(hero3d.group); hero3d = null; hero3dId = null; }
      const inst = createMagnificHeroInstance(id);
      if (inst) {
        inst.group.visible = false;
        root.add(inst.group);
        hero3d = inst;
        hero3dId = id;
        last3dMode = '';
      }
    } catch { /* fall back to 2D */ }
    finally { if (hero3dLoading === id) hero3dLoading = null; }
  }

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
  let bakkarRunCtrl = null;
  let bakkarRunTexture = null;
  let hero3d = null;
  let hero3dId = null;
  let hero3dLoading = null;
  let nileMode = false;
  let last3dMode = '';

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
    const p = loadTexture(loader, sheetUrl(id, state)).then((tex) => {
      pending.delete(key);
      if (tex) textureCache.set(key, tex);
      // A sheet that finishes loading becomes the visible runner straight away,
      // so the billboard never shows as an untextured white quad while it loads.
      if (tex && id === heroId && !material.map) {
        material.map = tex;
        material.needsUpdate = true;
        syncMeshVisibility();
      }
      return tex;
    }).catch((err) => {
      pending.delete(key);
      console.warn('[hero] texture load failed', id, state, err);
      return null;
    });
    pending.set(key, p);
    return p;
  }

  function preloadHero(id) {
    const hid = HEROES[id] ? id : 'girl';
    const sheets = [...STATES];
    // Preload directional sheets too so back/side/front switches don't stick on fallbacks.
    if (hid === 'bakkar') {
      sheets.push(...BAKKAR_EXTRA_SHEETS);
    }
    if (MAGNIFIC_HEROES.has(hid)) ensureHero3D(hid);
    return Promise.all(sheets.map((s) => ensureTexture(hid, s)));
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
    const exact = getTexture(heroId, state);
    if (!exact) ensureTexture(heroId, state); // lazy-load missing directional sheets
    const next = exact || getTexture(heroId, 'jump') || getTexture(heroId, 'run');
    if (next) {
      if (material.map !== next) {
        material.map = next;
        material.needsUpdate = true;
      }
      next.repeat.set(FRAME_W, FRAME_H);
      syncMeshVisibility();
    }
    // Only mark the requested sheet as current when we actually have it,
    // so a missing/late-loading sheet keeps retrying instead of getting stuck.
    if (exact) currentSheet = state;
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
    const prevHeroId = heroId;
    heroId = id;
    bakkarRunCtrl = null;
    bakkarRunTexture = null;
    last3dMode = '';
    // Dispose previous 3D hero resources to keep menu/game memory light.
    if (hero3d) {
      try { root.remove(hero3d.group); } catch {}
      hero3d = null;
      hero3dId = null;
    }
    if (prevHeroId && prevHeroId !== id && MAGNIFIC_HEROES.has(prevHeroId)) {
      try { disposeMagnificHero(prevHeroId); } catch {}
    }
    // Re-apply current visual on new hero sheets.
    const m = mode;
    mode = '__reset__';
    locked = false;
    play(m === '__reset__' ? 'idle' : m, { force: true, restart: true });
    ensureHero3D(id);
    syncMeshVisibility();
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

  // The billboard must never be shown without a texture: an unloaded map renders
  // as a solid white square, which is what a slow sheet looked like on mobile.
  function syncMeshVisibility() {
    const use3d = !!(hero3d && hero3dId === heroId && !nileMode);
    mesh.visible = visible && !!material.map && !use3d;
    if (hero3d) hero3d.group.visible = visible && use3d;
    shadow.visible = visible;
  }
  function setNileMode(on) {
    nileMode = !!on;
    last3dMode = '';
    syncMeshVisibility();
  }

  function setVisible(v) {
    visible = !!v;
    syncMeshVisibility();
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
        mesh.rotation.y = Math.atan2(_camDir.x, _camDir.z) - root.rotation.y;
      }
    }

    // Magnific textured Bakkar GLB (Run/Idle/Jump/Hit) for every state in running
    // maps (not Nile), so he never reverts to a 2D previous-character sprite.
    const use3dHero = !!(hero3d && hero3dId === heroId && !nileMode);
    if (hero3d) hero3d.group.visible = use3dHero && visible;
    mesh.visible = visible && !use3dHero;
    if (!use3dHero) last3dMode = '';
    if (use3dHero) {
      if (locked) {
        animTime += dt;
        if (animTime / Math.max(0.001, animDuration) >= 1 && onAnimEnd) {
          const cb = onAnimEnd; onAnimEnd = null; cb();
        }
      }
      const gb = hero3d.group;
      if (state.useHeading) {
        // Free-heading chapters (Al-Muizz): the root faces movement direction;
        // the model's +Z front is turned to align with the root's -Z forward.
        gb.rotation.y = Math.PI;
      } else if (camera) {
        root.getWorldPosition(_planePos);
        _camDir.copy(camera.position).sub(_planePos);
        _camDir.y = 0;
        // Model faces +Z: running forward points away from camera, backing up
        // toward the camera turns his face to the camera.
        if (_camDir.lengthSq() > 0.0001) {
          gb.rotation.y = state.frontView ? Math.atan2(_camDir.x, _camDir.z) : Math.atan2(-_camDir.x, -_camDir.z);
        }
      }
      gb.position.y = 0; // feet anchored to the ground (physics moves root)

      const acts = hero3d.actions;
      const run = acts.Run, idle = acts.Idle, jump = acts.Jump, hit = acts.Hit;
      const stopOthers = (keep) => {
        for (const k in acts) { const a = acts[k]; if (a && a !== keep) a.stop(); }
      };
      const playLoop = (a, timeScale = 1) => {
        if (!a) return false;
        stopOthers(a);
        if (!a.isRunning()) a.reset().play();
        a.setLoop(THREE.LoopRepeat);
        a.clampWhenFinished = false;
        a.timeScale = timeScale;
        return true;
      };
      const playOnce = (a, timeScale = 1, restart = false) => {
        if (!a) return false;
        stopOthers(a);
        if (restart || !a.isRunning()) a.reset().play();
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
        a.timeScale = timeScale;
        return true;
      };

      const modeChanged = mode !== last3dMode;
      last3dMode = mode;
      const hasClip = (a) => !!(a && a.getClip && a.getClip());

      if (mode === 'run') {
        const runTimeScale = (heroId === 'hady') ? 1.0 : Math.max(0.35, Math.min(1.6, (state.speed || 0) / 7.8));
        const played = playLoop(run, runTimeScale);
        if (!played) {
          hero3d.mixer.stopAllAction();
          // Procedural fallback for static GLB models (no run clip): bob + lean.
          const sp = Math.max(0.35, Math.min(1.6, (state.speed || 0) / 7.8));
          gb.position.y += Math.abs(Math.sin(animTime * 10 * sp)) * 0.06;
          gb.rotation.x = 0.08;
          gb.rotation.z = Math.sin(animTime * 10 * sp) * 0.04;
        }
        hero3d.mixer.update(dt);
      } else if (mode === 'idle') {
        const played = playLoop(idle, 1);
        if (!played) {
          hero3d.mixer.stopAllAction();
          gb.position.y += Math.sin(animTime * 2.2) * 0.015;
          gb.rotation.x = 0;
          gb.rotation.z = Math.sin(animTime * 1.4) * 0.01;
        }
        hero3d.mixer.update(dt);
      } else if (mode === 'jump') {
        // Play Jump once; physics handles the actual lift/landing and main.js
        // switches back to run/idle on landing.
        const played = playOnce(jump, 1, modeChanged) || playLoop(run, 0.8);
        if (!hasClip(jump)) {
          // Procedural jump pose for static models.
          gb.rotation.x = -0.18;
          gb.rotation.z = Math.sin(animTime * 6) * 0.03;
        }
        hero3d.mixer.update(dt);
      } else if (mode === 'collision') {
        const played = playOnce(hit, 1, modeChanged);
        if (!played) {
          hero3d.mixer.stopAllAction();
          hero3d.mixer.update(0);
          const b = hero3d.bones, d = hero3d.defaults;
          let hasBones = false;
          for (const name in d) { const bone = b[name]; if (bone) { hasBones = true; bone.rotation.set(d[name].x, d[name].y, d[name].z); } }
          if (!hasBones) {
            // Procedural hit flinch for static models.
            gb.rotation.x = 0.28;
            gb.rotation.z = Math.sin(animTime * 18) * 0.12;
            gb.position.y += Math.sin(animTime * 22) * 0.03;
          }
        } else {
          hero3d.mixer.update(dt);
        }
      } else if (mode === 'win' || mode === 'loss') {
        // No dedicated clip; use Idle as a base and add a small pose offset.
        if (!playLoop(idle, 1)) hero3d.mixer.stopAllAction();
        hero3d.mixer.update(dt);
        const b = hero3d.bones;
        const find = (...names) => names.map((n) => b[n]).find(Boolean);
        const LA = find('LeftArm', 'mixamorig:LeftArm'), RA = find('RightArm', 'mixamorig:RightArm');
        const SP = find('Spine', 'mixamorig:Spine');
        if (mode === 'win') {
          if (LA) { LA.rotation.z = 2.5; LA.rotation.x = -0.3; }
          if (RA) { RA.rotation.z = -2.5; RA.rotation.x = -0.3; }
          gb.position.y = Math.abs(Math.sin(animTime * 8)) * 0.12;
        } else {
          if (SP) SP.rotation.x += 0.55;
          if (LA) LA.rotation.z += 0.2; if (RA) RA.rotation.z -= 0.2;
        }
      } else {
        playLoop(idle, 1);
        hero3d.mixer.update(dt);
      }
      return;
    }

    if (locked) {
      animTime += dt;
      const t = Math.min(1, animTime / Math.max(0.001, animDuration));
      const frame = Math.min(FRAME_COUNT - 1, Math.floor(t * FRAME_COUNT));
      applyFrame(frame);
      if (t >= 1 && onAnimEnd) {
        const cb = onAnimEnd;
        onAnimEnd = null;
        cb();
      }
      return;
    }

    const frontView = !!state.frontView;
    const speed = state.speed || 0;
    const speedRatio = Math.max(0, Math.min(1.25, speed / 7.8));
    const viewSector = state.viewSector || (frontView ? 'front' : 'back'); // front|right|back|left
    const moveRight = typeof state.moveRight === 'number' ? state.moveRight : 0;

    // Default facing for non-Bakkar heroes (Bakkar has explicit directional sheets/overrides).
    if (heroId !== 'bakkar') {
      if (Math.abs(moveRight) > 0.12) {
        mesh.scale.x = moveRight > 0 ? -1 : 1;
      } else if (speed < 0.2) {
        // keep last facing when idle
      }
    }

    if (mode === 'jump') {
      const vy = state.vy || 0;
      const grounded = !!state.grounded;
      let pose;
      if (grounded) { pose = speed > 0.6 ? 7 : 6; }
      else if (vy > 3.2) pose = 1;
      else if (vy > 1.2) pose = 2;
      else if (vy > 0.2) pose = 3;
      else if (vy > -1.4) pose = 4;
      else pose = 5;

      if (heroId === 'bakkar') {
        const sheet = (viewSector === 'front') ? 'jump-front' : 'jump';
        if (currentSheet !== sheet) setSheet(sheet, pose);
        else applyFrame(pose);
        if (viewSector === 'left') mesh.scale.x = -Math.abs(mesh.scale.x || 1);
        else if (viewSector === 'right') mesh.scale.x = Math.abs(mesh.scale.x || 1);
        else mesh.scale.x = Math.abs(mesh.scale.x || 1);
        return;
      }

      if (frontView) {
        if (currentSheet !== 'win' || frameIndex !== 0) setSheet('win', 0);
        return;
      }
      if (currentSheet !== 'jump') setSheet('jump', pose);
      else applyFrame(pose);
      return;
    }

    if (mode === 'run') {
      if (heroId === 'bakkar') {
        if (viewSector === 'front') {
          if (currentSheet !== 'run-front') { setSheet('run-front', 0); frameClock = 0; }
          frameClock += dt;
          const frameDur = 1 / 12;
          while (frameClock >= frameDur) { frameClock -= frameDur; applyFrame((frameIndex + 1) % FRAME_COUNT); }
          mesh.scale.x = Math.abs(mesh.scale.x || 1);
          return;
        }
        if (viewSector === 'right' || viewSector === 'left') {
          if (currentSheet !== 'run-right') { setSheet('run-right', 0); frameClock = 0; }
          frameClock += dt;
          const frameDur = 1 / 12;
          while (frameClock >= frameDur) { frameClock -= frameDur; applyFrame((frameIndex + 1) % FRAME_COUNT); }
          mesh.scale.x = viewSector === 'left' ? -Math.abs(mesh.scale.x || 1) : Math.abs(mesh.scale.x || 1);
          return;
        }
        // back/rear: use BakkarRun controller
        const tex = getTexture('bakkar', 'run');
        if (tex) {
          if (material.map !== tex) { material.map = tex; }
          tex.repeat.set(FRAME_W, FRAME_H);
          if (bakkarRunTexture !== tex) { bakkarRunTexture = tex; bakkarRunCtrl = createBakkarRun(tex); }
          if (bakkarRunCtrl) bakkarRunCtrl(dt, speedRatio * 0.75);
          currentSheet = 'run';
          syncMeshVisibility();
          mesh.scale.x = Math.abs(mesh.scale.x || 1);
          return;
        }
      }

      if (frontView) {
        if (currentSheet !== 'win') { setSheet('win', 0); frameClock = 0; }
        frameClock += dt;
        const frameDur = 1 / 8;
        while (frameClock >= frameDur) { frameClock -= frameDur; applyFrame((frameIndex + 1) % FRAME_COUNT); }
        return;
      }
      if (currentSheet !== 'run') setSheet('run', 0);
      frameClock += dt;
      const frameDur = 1 / RUN_FPS;
      while (frameClock >= frameDur) { frameClock -= frameDur; applyFrame((frameIndex + 1) % FRAME_COUNT); }
      return;
    }

    // idle
    if (heroId === 'bakkar') {
      const sheet = (viewSector === 'front') ? 'jump-front' : 'jump';
      if (currentSheet !== sheet || frameIndex !== 0) setSheet(sheet, 0);
      if (viewSector === 'left') mesh.scale.x = -Math.abs(mesh.scale.x || 1);
      else if (viewSector === 'right') mesh.scale.x = Math.abs(mesh.scale.x || 1);
      else mesh.scale.x = Math.abs(mesh.scale.x || 1);
      return;
    }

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
    bakkarRunCtrl = null;
    bakkarRunTexture = null;
    setSheet('jump', 0);
    mesh.visible = true;
    if (hero3d) { hero3d.group.visible = false; hero3d.group.position.y = 0; }
    last3dMode = '';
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
    setNileMode,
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
