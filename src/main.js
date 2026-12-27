import * as THREE from 'three';
import { createAtmosphere } from './atmosphere.js';
import { createWorld, sampleGround, islandSurfaceY, GOAL_DISTANCE, GATE_Z } from './world.js';
import * as Aswan from './Aswan.js';
import * as Giza from './Giza.js';
import * as Muizz from './Muizz.js';
import * as Nile from './Nile.js';
import { createHero, getHeroDefs } from './hero.js';
import { createRashida } from './rashida.js';
import { createAudio } from './audio.js';
import { clamp, damp, dampAngle, formatTime, moveToward, storageGet, storageSet } from './utils.js';

// --- Tunables ---
const RUN_SPEED = 7.8;
const GRAVITY = 28;
const JUMP_SPEED = 11.4;
const GROUND_ACCEL = 58;
const AIR_ACCEL = 24;
const FRICTION = 44;
const EDGE_MARGIN = 0.42;
const COLLECT_RADIUS = 1.5;
const WISP_RADIUS = 1.25;
const START_Z = 2.6;
const STORAGE_BEST = 'rc_best_distance_v1';
const STORAGE_BEST_MOTES = 'rc_best_motes_v1';
const STORAGE_HERO = 'rc_hero_v1';
const STORAGE_TOUCH_CONTROLS = 'rc_touch_controls_v1';
const STORAGE_DIFFICULTY = 'rc_difficulty_v1';
const STORAGE_CHAPTER = 'rc_chapter_v1';
const STORAGE_ASWAN_BEST = 'rc_aswan_best_distance_v1';
const STORAGE_ASWAN_BEST_MOTES = 'rc_aswan_best_motes_v1';
const STORAGE_GIZA_BEST = 'rc_giza_best_distance_v1';
const STORAGE_GIZA_BEST_MOTES = 'rc_giza_best_motes_v1';
const STORAGE_NILE_BEST = 'rc_nile_best_distance_v1';
const STORAGE_NILE_BEST_MOTES = 'rc_nile_best_motes_v1';
const STORAGE_MUIZZ_BEST = 'rc_muizz_best_distance_v1';
const STORAGE_MUIZZ_BEST_MOTES = 'rc_muizz_best_motes_v1';

// Labels for the top bar and the distance panel, per chapter actually being played.
const CHAPTER_META = {
  skyway: { bar: 'Chapter I · The Skyway', mission: 'Skyway ascent' },
  aswan: { bar: 'Chapter II · Aswan', mission: 'Aswan islands' },
  cairo: { bar: 'Chapter III · Giza', mission: 'Giza plateau' },
  nile: { bar: 'Chapter IV · Nile River', mission: 'Nile river run' },
    muizz: { bar: 'Chapter V - Al-Muizz Street', mission: 'Al-Muizz run' },
  };

// Per-map background music (swap this per map/theme).
const MAP_MUSIC_SRC = '/audio/map1-funny.mp3';
const MAP_MUSIC_VOLUME = 0.28;
const BAKKAR_ASWAN_MUSIC_SRC = '/audio/bakkar-aswan.mp3';
const BAKKAR_ASWAN_MUSIC_VOLUME = 0.16; // lower so SFX remain audible
// Al-Muizz Street: busy market recording layered over a quieter muezzin street
// bed with a soft oud bed underneath, all looping together at low volume;
// Muizz only. Levels step down so the layers blend without clashing.
const MUIZZ_MIX_VOLUME = MAP_MUSIC_VOLUME;
const MUIZZ_MUSIC_MIX = [
  { src: '/audio/muizz-market-walk.mp3', volume: 0.86 }, // primary, clearer
  { src: '/audio/muizz-street-muezzin.mp3', volume: 0.42 }, // quieter underneath
  { src: '/audio/muizz-arabic-oud.mp3', volume: 0.24 }, // softest oud bed
];
const MAP_AMBIENCE_SRC = '/audio/map1-birds.mp3';
const MAP_AMBIENCE_VOLUME = 0.18;
const DESERT_WIND_SRC = '/audio/wind-desert.mp3';
const DESERT_WIND_VOLUME = 0.10;

// Giza (Cairo chapter) layered background music: quiet looping mix with soft crossfades.
// Levels are deliberately low so the three tracks blend without overpowering SFX.
const GIZA_MIX_VOLUME = MAP_MUSIC_VOLUME;
const GIZA_MUSIC_MIX = [
  { src: '/audio/giza-mother-earth.mp3', volume: 0.50 },
  { src: '/audio/giza-war-drums.mp3', volume: 0.24 },
  { src: '/audio/giza-forgotten-keep.mp3', volume: 0.22 },
];

// Character SFX.
const BOBO_LAUGH_SRC = '/audio/bobo-laugh.mp3';
const SOFI_LAUGH_SRC = '/audio/sofi-laugh.mp3';
const SOFI_HIT_SRC = '/audio/sofi-hit.mp3';
const RASHIDA_GOAT_SRC = '/audio/rashida-goat.mp3';
const BAKKAR_CALL_RASHIDA_SRC = '/audio/bakkar-calls-rashida.mp3';
// Bakkar calls Rashida at most once per 100 m of progress, or sooner if she
// somehow falls very far behind (latch re-arms when she is back at his side).
// Calls stop in the last 80 m before the map goal.
const BAKKAR_CALL_EVERY_M = 100;
const BAKKAR_CALL_FAR_DIST = 17.5;
const BAKKAR_CALL_REARM_DIST = 5.5;
const BAKKAR_CALL_END_MARGIN = 80;
const BAKKAR_CALL_SOUND_GAP = 1.4; // trimmed call clip + safety gap
const CROC_SOUND_SRC = '/audio/crocodile-sound.mp3';
const GIZA_MONSTER_SRC = '/audio/pharaoh-monster.mp3';
const FALL_LOSE_SRC = '/audio/fall-lose.mp3';
const RUN_LOOP_SRC = '/audio/run-gravel.mp3';

const $ = (id) => document.getElementById(id);

function detectTouch() {
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return coarse || (navigator.maxTouchPoints > 0 && mobileUA);
}

function boot() {
  const loading = $('loading');
  const loadingSub = $('loadingSub');

  const touchDevice = detectTouch();
  const mobileLike =
    touchDevice &&
    (window.matchMedia('(pointer: coarse)').matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
      Math.min(window.screen.width, window.screen.height) < 820);
  const quality = mobileLike ? 'low' : 'high';

  const audio = createAudio();
  audio.setMusic(MAP_MUSIC_SRC, { volume: MAP_MUSIC_VOLUME, loop: true });
  audio.setRunLoop(RUN_LOOP_SRC, { volume: 0.28 });
  document.body.classList.toggle('is-touch', touchDevice);
  document.body.classList.toggle('is-muted', audio.isMuted());
  document.body.classList.add('is-title');

  // ————————————————————————————— Renderer —————————————————————————————
  const app = $('app');
  const titleBackdrop = $('titleBackdrop');
  let titleBackdropImageSet = false;
  const SCENE_SKY = {
    skyway: { background: new THREE.Color(0x9ac6ff), fog: new THREE.FogExp2(0xbfd9ff, 0.0062) },
    aswan: { background: new THREE.Color(0xffebbf), fog: new THREE.FogExp2(0xffe6bb, 0.010) },
    cairo: { background: new THREE.Color(0x9fd2ff), fog: new THREE.FogExp2(0xf3d7a8, 0.0068) },
    nile: { background: new THREE.Color(0x8fc4e8), fog: new THREE.FogExp2(0xc9dec9, 0.0068) },
    muizz: { background: new THREE.Color(0xe9c29b), fog: new THREE.FogExp2(0xe6c4a4, 0.0022) },
  };
  const renderer = new THREE.WebGLRenderer({
    antialias: quality === 'high',
    alpha: true,
    stencil: false,
    depth: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.7;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.12, 1400);
  const atmosphere = createAtmosphere(scene, renderer, quality);
  const world = createWorld(scene, quality);
  world.group = world.group || scene; // skyway world adds directly to scene
  const urlChapter = new URLSearchParams(window.location.search).get('chapter');
  const savedChapter = storageGet(STORAGE_CHAPTER, 'skyway');
  const requestedChapter = urlChapter || savedChapter;
  let chapter =
    requestedChapter === 'nile' ? 'nile' :
    requestedChapter === 'muizz' ? 'muizz' :
    (requestedChapter === 'cairo' && (urlChapter === 'cairo' || Giza.isCairoUnlocked())) ? 'cairo' :
    (requestedChapter === 'aswan' && (urlChapter === 'aswan' || Aswan.isAswanUnlocked())) ? 'aswan' : 'skyway';
  {
    const a = currentAmbience();
    audio.setAmbienceTrack(a.src, { volume: a.volume, loop: true });
  }
  let aswanLevel = null;
  let aswanRun = null;
  let aswanLoadToken = 0;
let chapterSwitchToken = 0;
  let aswanMoteGroup = null;
  let aswanMoteMeshes = [];
  let aswanMotesCollected = 0;
  let aswanGate = null;
  let aswanFinishArmed = false;
  let gizaLevel = null;
  let gizaRun = null;
  let gizaLoadToken = 0;
  let gizaMoteGroup = null;
  let gizaMoteMeshes = [];
  let gizaMotesCollected = 0;
  let gizaGate = null;
  let gizaFinishArmed = false;
  let nileLevel = null;
  let nileLoadToken = 0;
  let nileLaneLatch = 0;
  let nileJumpLatch = false;
  let muizzLevel = null;
  let muizzLoadToken = 0;
  let muizzRun = null;
  let muizzMoteGroup = null;
  let muizzMoteMesh = null;
  let muizzMoteVisible = [];
  const muizzMoteDummy = new THREE.Object3D();
  let muizzMotesCollected = 0;
  let muizzRewardsOpened = 0;
  let muizzShortcutsUsed = 0;
  let muizzFinishArmed = false;

  function chapterLength() { return chapter === 'muizz' ? Muizz.length : chapter === 'nile' ? Nile.length : chapter === 'cairo' ? Giza.length : chapter === 'aswan' ? Aswan.length : GOAL_DISTANCE; }
  function chapterGoalZ() { return chapter === 'muizz' ? -Muizz.length : chapter === 'nile' ? -Nile.length : chapter === 'cairo' ? -Giza.length : chapter === 'aswan' ? -Aswan.length : GATE_Z; }
  function chapterTotalMotes() { return chapter === 'muizz' ? Muizz.motes.length : chapter === 'nile' ? Nile.coins.length : chapter === 'cairo' ? Giza.motes.length : chapter === 'aswan' ? Aswan.motes.length : world.totalMotes; }
  function chapterCollected() { return chapter === 'muizz' ? muizzMotesCollected : chapter === 'nile' ? (nileLevel ? nileLevel.score : 0) : chapter === 'cairo' ? gizaMotesCollected : chapter === 'aswan' ? aswanMotesCollected : motesCollected; }

  function currentMusic() {
    // Giza and Al-Muizz always use their own layered mixes (see
    // applyMusicForContext), even when Bakkar is selected. Bakkar's Mounir
    // song is Aswan-only.
    if (chapter === 'cairo' || chapter === 'muizz') return null;
    if (chapter === 'aswan' && selectedHero === 'bakkar') {
      return { src: BAKKAR_ASWAN_MUSIC_SRC, volume: BAKKAR_ASWAN_MUSIC_VOLUME };
    }
    return { src: MAP_MUSIC_SRC, volume: MAP_MUSIC_VOLUME };
  }

  function currentAmbience() {
    if (chapter === 'cairo') {
      return { src: DESERT_WIND_SRC, volume: DESERT_WIND_VOLUME };
    }
    return { src: MAP_AMBIENCE_SRC, volume: MAP_AMBIENCE_VOLUME };
  }

  function applyMusicForContext() {
    const sliderRaw = ui && ui.musicVolume ? Number(ui.musicVolume.value) : NaN;
    const slider = Number.isFinite(sliderRaw) ? Math.max(0, Math.min(100, sliderRaw)) / 100 : null;
    if (chapter === 'cairo') {
      audio.setMusicMix(GIZA_MUSIC_MIX, { volume: slider == null ? GIZA_MIX_VOLUME : slider });
      if (state === 'playing' && !audio.isMuted()) audio.playMusic();
      return;
    }
    if (chapter === 'muizz') {
      audio.setMusicMix(MUIZZ_MUSIC_MIX, {
        volume: slider == null ? MUIZZ_MIX_VOLUME : slider,
        pattern: [[1, 1, 1]], // fixed blend: market walk > muezzin > oud bed
        rotateMs: 0,
      });
      if (state === 'playing' && !audio.isMuted()) audio.playMusic();
      return;
    }
    const m = currentMusic();
    const scale = m.src === BAKKAR_ASWAN_MUSIC_SRC
      ? (BAKKAR_ASWAN_MUSIC_VOLUME / MAP_MUSIC_VOLUME)
      : 1;
    const volume = slider == null ? m.volume : slider * scale;
    audio.setMusic(m.src, { volume, loop: true });
    if (state === 'playing' && !audio.isMuted()) audio.playMusic();
  }

  function applyAmbienceForContext() {
    const a = currentAmbience();
    const sliderRaw = ui && ui.ambienceVolume ? Number(ui.ambienceVolume.value) : NaN;
    const vol = Number.isFinite(sliderRaw) ? Math.max(0, Math.min(100, sliderRaw)) / 100 : a.volume;
    audio.setAmbienceTrack(a.src, { volume: vol, loop: true });
    if (state === 'playing' && !audio.isMuted()) audio.playAmbienceTrack();
  }

  function makeAswanMoteVisuals() {
    if (aswanMoteGroup) { scene.remove(aswanMoteGroup); aswanMoteGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
    aswanMoteGroup = new THREE.Group();
    aswanMoteGroup.name = 'aswan-motes';
    aswanMoteMeshes = [];
    const geo = new THREE.SphereGeometry(0.22, 12, 12);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd37a, transparent: true, opacity: 0.95, toneMapped: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff2bf, transparent: true, opacity: 0.28, toneMapped: false, depthWrite: false });
    for (const m of Aswan.motes) {
      const g = new THREE.Group();
      g.position.set(m.x, m.y, m.z);
      const core = new THREE.Mesh(geo, mat);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), glowMat);
      g.add(halo); g.add(core);
      g.userData.id = m.id;
      g.userData.baseY = m.y;
      aswanMoteGroup.add(g);
      aswanMoteMeshes.push(g);
    }
    aswanMoteGroup.visible = chapter === 'aswan';
    scene.add(aswanMoteGroup);
  }

  function resetAswanRunState() {
    aswanRun = Aswan.newAswanRun();
    aswanMotesCollected = 0;
    aswanFinishArmed = false;
    for (const g of aswanMoteMeshes) g.visible = true;
  }

  function collectAswanMotesNear(px, py, pz) {
    if (!aswanRun) return;
    const r2 = COLLECT_RADIUS * COLLECT_RADIUS;
    for (const g of aswanMoteMeshes) {
      if (!g.visible) continue;
      const dx = g.position.x - px;
      const dy = g.position.y - py;
      const dz = g.position.z - pz;
      if (dx*dx + dy*dy + dz*dz <= r2) {
        if (aswanRun.collect(g.userData.id)) {
          g.visible = false;
          aswanMotesCollected = aswanRun.score;
          if (streakTimer <= 0) streak = 0;
          streak += 1;
          streakTimer = 2.8;
          audio.collect(streak - 1);
          popMoteCard();
          updateHud();
          if (aswanMotesCollected === Aswan.motes.length) {
            showToast('Every sun mote gathered — the Nile shines!', 'gold', 3000);
          }
        }
      }
    }
  }

  function aswanGroundAt(x, z, margin = EDGE_MARGIN) {
    const d = -z;
    if (d < -20 || d > Aswan.length + 20) return null;
    const idx = Math.floor(d / 20);
    for (let i = Math.max(0, idx - 1); i <= Math.min(Aswan.platforms.length - 1, idx + 1); i++) {
      const p = Aswan.platforms[i];
      if (d >= p.start - margin && d <= p.end + margin && Math.abs(x - p.x) <= p.halfWidth + margin) {
        return { y: p.height, island: { index: i, cx: p.x, cz: -(p.start + p.end) / 2, radius: (p.end - p.start) / 2, surfaceY: p.height } };
      }
    }
    return null;
  }


  // All 180 sun motes live in one InstancedMesh: one draw call and one shared
  // material instead of 180 meshes each carrying its own cloned PBR material.
  let gizaMoteMesh = null;
  let gizaMoteVisible = [];
  const gizaMoteDummy = new THREE.Object3D();

  function writeGizaMote(i, visible) {
    const m = Giza.motes[i];
    gizaMoteDummy.position.set(m.x, m.y, m.z);
    gizaMoteDummy.scale.setScalar(visible ? 1 : 0);
    gizaMoteDummy.updateMatrix();
    gizaMoteMesh.setMatrixAt(i, gizaMoteDummy.matrix);
  }

  function makeGizaMoteVisuals() {
    if (gizaMoteGroup) { scene.remove(gizaMoteGroup); gizaMoteGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
    gizaMoteGroup = new THREE.Group();
    gizaMoteGroup.name = 'giza-motes';
    gizaMoteMeshes = [];
    const geom = new THREE.OctahedronGeometry(0.34, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffd37a, emissive: 0xffb84d, emissiveIntensity: 1.6, roughness: 0.35, metalness: 0.1 });
    gizaMoteMesh = new THREE.InstancedMesh(geom, mat, Giza.motes.length);
    gizaMoteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    gizaMoteMesh.frustumCulled = false;
    gizaMoteVisible = Giza.motes.map(() => true);
    for (let i = 0; i < Giza.motes.length; i++) writeGizaMote(i, true);
    gizaMoteMesh.instanceMatrix.needsUpdate = true;
    gizaMoteGroup.add(gizaMoteMesh);
    gizaMoteGroup.visible = chapter === 'cairo';
    scene.add(gizaMoteGroup);
  }

  function resetGizaRunState() {
    gizaRun = Giza.newCairoRun();
    gizaMotesCollected = 0;
    gizaFinishArmed = false;
    if (gizaMoteMesh) {
      for (let i = 0; i < Giza.motes.length; i++) { gizaMoteVisible[i] = true; writeGizaMote(i, true); }
      gizaMoteMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function collectGizaMotesNear(px, py, pz) {
    if (!gizaRun) return;
    let got = 0;
    for (let i = 0; i < Giza.motes.length; i++) {
      if (!gizaMoteVisible[i]) continue;
      const m = Giza.motes[i];
      const dx = m.x - px;
      const dy = (m.y + 0.2) - py;
      const dz = m.z - pz;
      if ((dx * dx + dy * dy + dz * dz) < (1.35 * 1.35)) {
        if (gizaRun.collect(m.id)) {
          gizaMoteVisible[i] = false;
          writeGizaMote(i, false);
          if (gizaMoteMesh) gizaMoteMesh.instanceMatrix.needsUpdate = true;
          gizaMotesCollected = gizaRun.score;
          got++;
          audio.collect();
        }
      }
    }
    if (got > 0) {
      ui.moteNow.textContent = String(gizaMotesCollected);
      ui.motesCard.classList.remove('pop');
      void ui.motesCard.offsetWidth;
      ui.motesCard.classList.add('pop');
      if (gizaMotesCollected === Giza.motes.length) showToast('All sun motes! The pyramids glow.', 'gold', 2200);
      else showToast(`+${got} sun mote${got > 1 ? 's' : ''}`, 'gold', 900);
    }
  }

  function collectMuizzMotesNear(px, py, pz) {
    if (!muizzRun) return;
    let got = 0;
    let touched = false;
    const r2 = 1.4 * 1.4;
    for (let i = 0; i < Muizz.motes.length; i++) {
      if (!muizzMoteVisible[i]) continue;
      const m = Muizz.motes[i];
      if (Math.abs(m.x - px) > 1.5 || Math.abs(m.z - pz) > 1.5) continue;
      const dx = m.x - px;
      const dy = m.y - py;
      const dz = m.z - pz;
      if ((dx * dx + dy * dy + dz * dz) < r2) {
        if (muizzRun.collect(m.id)) {
          muizzMoteVisible[i] = false;
          writeMuizzMote(i, false);
          touched = true;
          muizzMotesCollected = muizzRun.score;
          got++;
          audio.collect();
        }
      }
    }
    if (touched && muizzMoteMesh) muizzMoteMesh.instanceMatrix.needsUpdate = true;
    if (got > 0) {
      ui.moteNow.textContent = String(muizzMotesCollected);
      ui.motesCard.classList.remove('pop');
      void ui.motesCard.offsetWidth;
      ui.motesCard.classList.add('pop');
      if (muizzMotesCollected === Muizz.motes.length) showToast('All gold coins collected!', 'gold', 2200);
      else showToast(`+${got} gold coin${got > 1 ? 's' : ''}`, 'gold', 900);
      const ready = muizzRun.claimReadyRewards();
      for (const lane of ready) {
        if (muizzLevel && muizzLevel.openReward(lane.id)) {
          muizzRewardsOpened++;
          flashScreen('radial-gradient(circle at 50% 55%, rgba(255,224,138,0.65), rgba(160,105,20,0.2))', 0.5, 520);
          showToast(`Treasure chest unlocked - ${lane.label}!`, 'gold', 2200);
        }
      }
    }
  }

  function gizaGroundAt(x, z, margin = EDGE_MARGIN) {
    const d = -z;
    if (d < -20 || d > Giza.length + 20) return null;
    const idx = Math.floor(d / 20);
    for (let i = Math.max(0, idx - 1); i <= Math.min(Giza.platforms.length - 1, idx + 1); i++) {
      const p = Giza.platforms[i];
      if (d >= p.start - margin && d <= p.end + margin && Math.abs(x - p.x) <= p.halfWidth + margin) {
        return { y: p.height, island: { index: i, cx: p.x, cz: -(p.start + p.end) / 2, radius: (p.end - p.start) / 2, surfaceY: p.height } };
      }
    }
    return null;
  }
  const heroDefs = getHeroDefs();
  const storedHero = storageGet(STORAGE_HERO, 'girl');
  let selectedHero = heroDefs[storedHero] ? storedHero : 'girl';
  let difficulty = storageGet(STORAGE_DIFFICULTY, 'medium');
  if (!['beginner', 'medium', 'hard'].includes(difficulty)) difficulty = 'medium';
  function maxHpForDifficulty(d = difficulty) { return d === 'beginner' ? 5 : d === 'hard' ? 2 : 3; }
  function hitInvulnForDifficulty(d = difficulty) { return d === 'beginner' ? 2.1 : d === 'hard' ? 1.4 : 1.7; }
  const hero = createHero(selectedHero);
  scene.add(hero.group);
  const rashida = createRashida(scene, import.meta.env.BASE_URL + 'assets/');
  // Menu perf: don't preload hero/map assets before the player chooses a map and starts.

  // ————————————————————————————— UI refs —————————————————————————————
  const ui = {
    distNow: $('distNow'),
    progressFill: $('progressFill'),
    progressPip: $('progressPip'),
    progress: document.querySelector('.progress'),
    moteNow: $('moteNow'),
    moteTotal: $('moteTotal'),
    heartsRow: $('heartsRow'),
    bossCard: $('bossCard'),
    bossHpFill: $('bossHpFill'),
    bossHpNow: $('bossHpNow'),
    bossHpMax: $('bossHpMax'),
    bossDiff: $('bossDiff'),
    motesCard: document.querySelector('.motes-card'),
    tutorial: $('tutorial'),
    toast: $('toast'),
    flash: $('flash'),
    startScreen: $('screenStart'),
    pauseScreen: $('screenPause'),
    winScreen: $('screenWin'),
    pauseBtn: $('pauseBtn'),
    soundBtn: $('soundBtn'),
    startBtn: $('startBtn'),
    resumeBtn: $('resumeBtn'),
    restartBtn: $('restartBtn'),
    againBtn: $('againBtn'),
    titleBtn: $('titleBtn'),
    jumpBtn: $('jumpBtn'),
    joystick: $('joystick'),
    joystickBase: $('joystick-base'),
    joystickStick: $('joystick-stick'),
    bestStart: $('bestStart'),
    startMotes: $('startMotes'),
    pauseDist: $('pauseDist'),
    pauseMotes: $('pauseMotes'),
    pauseTime: $('pauseTime'),
    winDist: $('winDist'),
    winMotes: $('winMotes'),
    winTime: $('winTime'),
    winBest: $('winBest'),
    winCopy: $('winCopy'),
    heroCards: Array.from(document.querySelectorAll('.hero-card[data-hero]')),
    chapterCards: Array.from(document.querySelectorAll('.chapter-card[data-chapter]')),
    aswanCard: aswanCard,
    aswanState: aswanState,
    gizaCard: $('cairoCard'),
    gizaState: $('cairoState'),
    nextChapterBtn: nextChapterBtn,
    chapterName: null,
    homeBtn: homeBtn,
    settingsBtn: settingsBtn,
    settingsScreen: screenSettings,
    settingsCloseBtn: settingsCloseBtn,
    settingsHomeBtn: settingsHomeBtn,
    settingsMuteBtn: settingsMuteBtn,
    musicVolume: musicVolume,
    ambienceVolume: ambienceVolume,
    settingsTouchControlsBtn: settingsTouchControlsBtn,
    difficultyOptions: document.getElementById('difficultyOptions'),
    difficultyButtons: Array.from(document.querySelectorAll('.difficulty-btn[data-difficulty]')),
    rotateBtn: document.getElementById('rotateBtn'),
    muizzWarn: $('muizzWarn'),
    muizzWarnText: $('muizzWarnText'),
  };

  // ————————————————————————————— State —————————————————————————————
  let state = 'title';
  let elapsed = 0;
  let runTime = 0;
  let rawElapsedMs = 0;
  let winRevealTimer = 0;
  let motesCollected = 0;
  let maxDistance = 0;
  let streak = 0;
  let streakTimer = 0;
  let invulnerable = 0;
  let shake = 0;
  let tutorialTimer = 0;
  let toastTimer = 0;
  let hasSeenWispMessage = false;
  let hasShownOpeningToast = false;
  let gateWarned = false;
  let hasShownBossHint = false;
  let midLaughPlayed = false;
  let sofiLaugh400Played = false;
  let rashidaBleatCooldown = 0;
  let bakkarCallLastM = 0;
  let bakkarFarCallArmed = true;
  let bakkarCallSoundCooldown = 0;
  let jumpBuffer = 0;
  let coyote = 0;
  let touchJumpHeld = false;
  let landRecover = 0;
  let firstFrameRendered = false;
  let lastFps = 60;

  const pressed = new Set();
  const joystick = { x: 0, y: 0, pointerId: null };

  const player = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    grounded: true,
    heading: 0,
    headingTarget: 0,
    island: null,
    speed: 0,
    landImpact: 0,
    hp: maxHpForDifficulty(),
    maxHp: maxHpForDifficulty(),
  };

  const checkpoint = { islandIndex: 0, x: 0, y: 0, z: START_Z };
  const startIsland = world.islands[0];

  const bootTitleMuizz = state === 'title' && chapter === 'muizz';
  const cam = {
    yaw: bootTitleMuizz ? 0.18 : 0.36,
    targetYaw: bootTitleMuizz ? 0.18 : 0.36,
    pitch: bootTitleMuizz ? 0.2 : 0.22,
    targetPitch: bootTitleMuizz ? 0.2 : 0.22,
    dist: bootTitleMuizz ? 8.5 : 8.4,
    zoom: 0,
    focus: new THREE.Vector3(0, 1.25, START_Z),
    lastLookTime: -99,
  };

  window.addEventListener('wheel', (e) => {
    if (state === 'title') return;
    e.preventDefault();
    cam.zoom = clamp(cam.zoom + Math.sign(e.deltaY) * 0.6, -3.5, 6);
  }, { passive: false });

  // Migrate verified Skyway completion for existing players.
  const prevBestSky = parseInt(storageGet(STORAGE_BEST, '0'), 10) || 0;
  if (prevBestSky >= GOAL_DISTANCE) Aswan.onSkywayVictory();
  if (chapter === 'aswan' && !Aswan.isAswanUnlocked()) chapter = 'skyway';

  ui.moteTotal.textContent = `/ ${chapterTotalMotes()}`;
  if (ui.startMotes) ui.startMotes.innerHTML = `<b>${chapterTotalMotes()}</b> sun motes`;
  syncChapterUi();
  applyChapterVisuals();
  if (chapter === 'aswan') { void loadAswanChapter().then((ok) => { if (ok) { resetRunState(); syncChapterUi(); } }); }
  // Al-Muizz Street is loaded lazily when a run starts so the main menu stays light.
  ui.soundBtn.setAttribute('aria-label', audio.isMuted() ? 'Unmute sound' : 'Mute sound');

  function syncHeroCards() {
    ui.heroCards.forEach((card) => {
      const id = card.dataset.hero;
      const on = id === selectedHero;
      card.classList.toggle('selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function rashidaShouldShow() {
    return selectedHero === 'bakkar' && chapter !== 'nile';
  }

  function syncRashidaVisibility() {
    if (!rashida) return;
    const on = rashidaShouldShow();
    if (rashida.mesh) rashida.mesh.visible = on;
    if (rashida.shadow) rashida.shadow.visible = on;
  }

  function selectHero(id, opts = {}) {
    if (!heroDefs[id]) return;
    selectedHero = id;
    storageSet(STORAGE_HERO, id);
    syncHeroCards();
    hero.setHero(id);
    if (nileLevel && nileLevel.setHero) nileLevel.setHero(id);
    // Rashida only walks with Bakkar, and never on the Nile River chapter.
    syncRashidaVisibility();
    if (rashida.mesh.visible && state === 'title') {
      rashida.reset(player.pos.x, player.pos.y, player.pos.z, player.heading);
    }
    // Keep menu light: don't preload hero assets while still on the menu/title.
    if (state !== 'title') {
      hero.preloadHero(id).then(() => {
        if (selectedHero === id) hero.play(hero.mode || 'idle', { force: true, restart: true });
      }).catch(() => {});
    }
    applyMusicForContext();
    applyAmbienceForContext();
    if (opts.announce) {
      const def = heroDefs[id];
      showToast(`${def.name} is ready to run`, 'gold', 1400);
    }
  }

  ui.heroCards.forEach((card) => {
    card.addEventListener('click', (e) => {
      e.preventDefault();
      const id = card.dataset.hero;
      if (!id) return;
      if (id !== selectedHero) audio.click();
      selectHero(id);
    });
  });

  syncHeroCards();
  selectHero(selectedHero);

  // ————————————————————————————— Sizing / quality —————————————————————————————
  let dprScale = 1;
  const baseDprCap = quality === 'low' ? 1.3 : 2.0;
  const minDprScale = quality === 'low' ? 0.72 : 0.6;

  const titleDprCap = quality === 'low' ? 0.85 : 1.0;

  function effectiveDpr() {
    const native = Math.min(window.devicePixelRatio || 1, baseDprCap);
    if (state === 'title') {
      // The menu only draws sprites over a static backdrop, so cap its pixel cost.
      return Math.max(0.7, Math.min(native, titleDprCap));
    }
    return Math.max(0.8, native * dprScale);
  }

  function resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const aspect = w / h;
    camera.aspect = aspect;
    camera.fov = aspect < 0.72 ? 62 : aspect < 1.0 ? 58 : aspect < 1.35 ? 54 : 51;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(effectiveDpr());
    renderer.setSize(w, h, false);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 180));
  if (screen.orientation && screen.orientation.addEventListener) {
    screen.orientation.addEventListener('change', () => setTimeout(resize, 120));
  }
  resize();

  // ————————————————————————————— Screens & overlays —————————————————————————————
  function setScreen(el, visible) {
    el.classList.toggle('hidden', !visible);
    el.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  function setBodyState(next) {
    const prev = state;
    state = next;
    document.body.classList.remove('is-title', 'is-playing', 'is-paused', 'is-won');
    document.body.classList.add(`is-${next}`);
    ui.pauseBtn.classList.toggle('hidden', next === 'title' || next === 'won');
    ui.homeBtn.classList.toggle('hidden', next === 'title');
    if (prev === 'title' || next === 'title') {
      resize();
    }
    if (next === 'title') {
      // The title scene is nearly static: bake the shadow map once and freeze it.
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
    } else if (prev === 'title') {
      renderer.shadowMap.autoUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    }
  }

  function showToast(text, tone = '', duration = 2400) {
    ui.toast.textContent = text;
    ui.toast.className = `toast show${tone ? ` ${tone}` : ''}`;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      ui.toast.classList.remove('show');
    }, duration);
  }

  function flashScreen(background, opacity = 0.55, duration = 420) {
    ui.flash.style.background = background;
    if (typeof ui.flash.animate === 'function') {
      ui.flash.getAnimations().forEach((a) => a.cancel());
      ui.flash.animate([{ opacity }, { opacity: 0 }], { duration, easing: 'ease-out' });
    }
  }

  function popMoteCard() {
    ui.motesCard.classList.remove('pop');
    // Force reflow so the animation can restart immediately.
    void ui.motesCard.offsetWidth;
    ui.motesCard.classList.add('pop');
  }

  function bestKeysFor(ch) {
    if (ch === 'nile') return { d: STORAGE_NILE_BEST, m: STORAGE_NILE_BEST_MOTES };
    if (ch === 'muizz') return { d: STORAGE_MUIZZ_BEST, m: STORAGE_MUIZZ_BEST_MOTES };
    if (ch === 'cairo') return { d: STORAGE_GIZA_BEST, m: STORAGE_GIZA_BEST_MOTES };
    if (ch === 'aswan') return { d: STORAGE_ASWAN_BEST, m: STORAGE_ASWAN_BEST_MOTES };
    return { d: STORAGE_BEST, m: STORAGE_BEST_MOTES };
  }
  function getBest(ch = chapter) {
    const k = bestKeysFor(ch);
    return { d: parseInt(storageGet(k.d, '0'), 10) || 0, m: parseInt(storageGet(k.m, '0'), 10) || 0 };
  }
  function updateRashida(dt) {
    bakkarCallSoundCooldown = Math.max(0, bakkarCallSoundCooldown - dt);
    if (!rashidaShouldShow()) {
      if (rashida.mesh.visible || rashida.shadow.visible) syncRashidaVisibility();
      return;
    }
    rashida.update(dt, player, camera, elapsed);
    rashidaBleatCooldown = Math.max(0, rashidaBleatCooldown - dt);
    const dx = rashida.mesh.position.x - player.pos.x;
    const dz = rashida.mesh.position.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    const playerSpeed = Math.hypot(player.vel.x, player.vel.z);
    const returning = rashida.returning;
    // occasional bleat when Bakkar is far/racing ahead (never over the call)
    if (!returning && rashidaBleatCooldown <= 0 && playerSpeed > 1.2 && dist > 3.2) {
      audio.playSfx(RASHIDA_GOAT_SRC, { volume: 0.28 });
      rashidaBleatCooldown = 7 + Math.random() * 6;
    }

    if (state !== 'playing') return;
    if (dist <= BAKKAR_CALL_REARM_DIST) bakkarFarCallArmed = true;

    // Never call Rashida in the last 80 m of the map, even if she is far.
    const endGuard = Math.max(0, chapterLength() - BAKKAR_CALL_END_MARGIN);
    if (maxDistance >= endGuard) return;
    if (bakkarCallSoundCooldown > 0) return;

    const sinceLastCall = maxDistance - bakkarCallLastM;
    const hundredMetersDue = sinceLastCall >= BAKKAR_CALL_EVERY_M;
    const veryFarDue = bakkarFarCallArmed && dist > BAKKAR_CALL_FAR_DIST;
    if (!hundredMetersDue && !veryFarDue) return;

    // Call her: short clear shout, then she runs back on the ground to Bakkar.
    // Any call resets the 100 m progress counter so calls never repeat early.
    audio.playSfx(BAKKAR_CALL_RASHIDA_SRC, { volume: 0.55 });
    bakkarCallLastM = maxDistance;
    bakkarFarCallArmed = false;
    bakkarCallSoundCooldown = BAKKAR_CALL_SOUND_GAP;
    rashida.recall(player);
  }

  function updateHearts() {
    if (!ui.heartsRow) return;
    const hearts = ui.heartsRow.querySelectorAll('.heart');
    hearts.forEach((el, i) => el.classList.toggle('on', i < player.hp));
  }

  function refreshBestBadge() {
    const { d: bestD, m: bestM } = getBest(chapter);
    ui.bestStart.textContent = (bestD <= 0 && bestM <= 0) ? 'No runs yet' : `${Math.round(bestD)} m / ${bestM} motes`;
  }
  function syncChapterUi() {
    const aswanUnlocked = Aswan.isAswanUnlocked();
    const cairoUnlocked = Giza.isCairoUnlocked() || aswanUnlocked && (parseInt(storageGet(STORAGE_ASWAN_BEST, '0'), 10) || 0) >= Aswan.length;
    if (cairoUnlocked && !Giza.isCairoUnlocked()) { try { Giza.onCairoVictory(); } catch {} }
    for (const card of ui.chapterCards) {
      const ch = card.dataset.chapter;
      const locked = ch !== 'nile' && ((ch === 'aswan' && !aswanUnlocked) || (ch === 'cairo' && !Giza.isCairoUnlocked()));
      const selected = ch === chapter;
      card.classList.toggle('locked', locked);
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');
      card.setAttribute('aria-disabled', locked ? 'true' : 'false');
    }
    if (ui.aswanState) ui.aswanState.textContent = aswanUnlocked ? 'Unlocked' : 'Complete Skyway to unlock';
    if (ui.gizaState) ui.gizaState.textContent = Giza.isCairoUnlocked() ? 'Unlocked' : 'Complete Aswan to unlock';
    if (ui.nextChapterBtn) {
      const showNext = (chapter === 'skyway' && aswanUnlocked) || (chapter === 'aswan' && Giza.isCairoUnlocked());
      ui.nextChapterBtn.classList.toggle('hidden', !showNext);
      const nextLabel = chapter === 'aswan' ? 'Next chapter: Giza' : 'Next chapter: Aswan';
      const span = ui.nextChapterBtn.querySelector('span');
      if (span) span.textContent = nextLabel;
    }
    if (ui.startMotes) ui.startMotes.innerHTML = chapter === 'muizz' ? `<b>${chapterTotalMotes()}</b> gold coins` : `<b>${chapterTotalMotes()}</b> sun motes`;
    if (ui.moteTotal) ui.moteTotal.textContent = `/ ${chapterTotalMotes()}`;
    const missionTotal = document.querySelector('.mission-numbers span');
    if (missionTotal) missionTotal.textContent = `/ ${Math.round(chapterLength())} m`;
    if (ui.progress) ui.progress.setAttribute('aria-valuemax', String(Math.round(chapterLength())));
    const motesLabel = document.querySelector('.motes-card .hud-label');
    if (motesLabel) motesLabel.textContent = (chapter === 'nile' || chapter === 'muizz') ? 'Gold coins' : 'Sun motes';
    const chapterMeta = CHAPTER_META[chapter] || CHAPTER_META.skyway;
    const brandSub = document.querySelector('#topbar .brand-sub');
    if (brandSub) brandSub.textContent = chapterMeta.bar;
    const missionLabel = document.querySelector('.mission .hud-label');
    if (missionLabel) missionLabel.innerHTML = `<span class="pulse-dot"></span> ${chapterMeta.mission}`;
    refreshBestBadge();
  }

  // ----------------------------- HUD -----------------------------
  let shownDistance = -1;
  let shownMotes = -1;
  let shownProgress = -1;

  function updateHud(force = false) {
    const totalLen = chapterLength();
    const progress = clamp(maxDistance / totalLen, 0, 1);
    const displayDist = Math.floor(maxDistance + 0.0001);
    const collected = chapterCollected();
    if (force || displayDist !== shownDistance) {
      shownDistance = displayDist;
      ui.distNow.textContent = String(Math.min(Math.round(totalLen), displayDist));
      ui.progress.setAttribute('aria-valuenow', String(Math.min(Math.round(totalLen), displayDist)));
    }
    if (force || Math.abs(progress - shownProgress) > 0.0008 || progress >= 1) {
      shownProgress = progress;
      ui.progressFill.style.transform = `scaleX(${progress.toFixed(4)})`;
      ui.progressPip.style.left = `${(progress * 100).toFixed(2)}%`;
    }
    if (force || collected !== shownMotes) {
      shownMotes = collected;
      ui.moteNow.textContent = String(collected);
    }
    if (ui.moteTotal) ui.moteTotal.textContent = `/ ${chapterTotalMotes()}`;
    if (ui.bossCard) {
      const boss = chapter === 'aswan' && aswanLevel ? aswanLevel.boss : null;
      const show = !!(boss && boss.active && !boss.defeated && state === 'playing');
      ui.bossCard.hidden = !show;
      if (show) {
        const ratio = clamp(boss.hp / boss.maxHp, 0, 1);
        ui.bossHpFill.style.width = `${(ratio * 100).toFixed(1)}%`;
        ui.bossHpNow.textContent = String(boss.hp);
        ui.bossHpMax.textContent = String(boss.maxHp);
        ui.bossDiff.textContent = boss.difficulty === 'hard' ? 'HARD' : boss.difficulty === 'beginner' ? 'EASY' : 'MEDIUM';
      }
    }
    if (ui.muizzWarn) {
      let warnText = '';
      if (chapter === 'muizz' && state === 'playing' && muizzLevel) {
        const o = muizzLevel.nearestObstacleAhead(player.pos.x, player.pos.z, 14);
        if (o) {
          const side = o.side === 'left' ? 'left' : o.side === 'right' ? 'right' : 'center';
          warnText = `${o.label} ahead - ${Math.max(1, Math.round(o.distance))} m - ${side} - jump!`;
        }
      }
      if (warnText) {
        if (ui.muizzWarnText.textContent !== warnText) ui.muizzWarnText.textContent = warnText;
        ui.muizzWarn.classList.add('show');
      } else {
        ui.muizzWarn.classList.remove('show');
      }
    }
  }

  function clearTransientUi() {
    window.clearTimeout(toastTimer);
    window.clearTimeout(tutorialTimer);
    ui.toast.classList.remove('show');
    ui.tutorial.classList.remove('dim');
    if (ui.muizzWarn) ui.muizzWarn.classList.remove('show');
  }

  // ————————————————————————————— Run lifecycle —————————————————————————————
  function resetPlayerToStart() {
    if (chapter === 'nile') {
      player.pos.set(0, 0, 0);
      player.vel.set(0, 0, 0);
      player.grounded = true;
      player.heading = 0;
      player.headingTarget = 0;
      player.island = null;
      player.speed = 0;
      player.landImpact = 0;
      checkpoint.islandIndex = 0;
      checkpoint.x = 0; checkpoint.z = 0; checkpoint.y = 0;
      nileLaneLatch = 0; nileJumpLatch = false;
      hero.group.position.set(0, 0.85, 0.38);
      hero.group.rotation.y = 0;
      hero.group.rotation.z = 0;
      hero.setVisible(!(chapter === 'nile' && nileLevel && nileLevel.usesRowingFrames()));
      hero.group.scale.setScalar(0.42);
      hero.reset();
      hero.play('idle', { force: true });
      applyChapterVisuals();
      return;
    }
    if (chapter === 'aswan' || chapter === 'cairo') {
      const startPlat = chapter === 'cairo' ? Giza.platforms[0] : Aswan.platforms[0];
      const sx = startPlat.x;
      const sz = 0;
      const sy = 0;
      player.pos.set(sx, sy, sz);
      player.vel.set(0, 0, 0);
      player.grounded = true;
      player.heading = 0;
      player.headingTarget = 0;
      player.island = { index: 0, cx: startPlat.x, cz: 0, surfaceY: 0 };
      player.speed = 0;
      player.landImpact = 0;
      checkpoint.islandIndex = 0;
      checkpoint.x = sx; checkpoint.z = sz; checkpoint.y = sy;
      hero.group.position.copy(player.pos);
      hero.group.rotation.y = 0;
      hero.setVisible(true);
      hero.reset();
      hero.play('idle', { force: true });
      return;
    }
    if (chapter === 'muizz') {
      const sx = 0;
      const sz = 1.2;
      const sy = muizzLevel ? muizzLevel.groundAt(sx, sz) : 0;
      player.pos.set(sx, sy, sz);
      player.vel.set(0, 0, 0);
      player.grounded = true;
      player.heading = 0;
      player.headingTarget = 0;
      player.island = null;
      player.speed = 0;
      player.landImpact = 0;
      checkpoint.islandIndex = 0;
      checkpoint.x = sx; checkpoint.z = sz; checkpoint.y = sy;
      cam.focus.set(sx, sy + 1.25, sz);
      hero.group.position.copy(player.pos);
      hero.group.rotation.y = 0;
      hero.setVisible(true);
      hero.reset();
      hero.play('idle', { force: true });
      applyChapterVisuals();
      return;
    }

    const y = islandSurfaceY(startIsland, 0, START_Z);
    player.pos.set(startIsland.cx, y, startIsland.cz + START_Z);
    player.vel.set(0, 0, 0);
    player.grounded = true;
    player.heading = 0;
    player.headingTarget = 0;
    player.island = startIsland;
    player.speed = 0;
    player.landImpact = 0;

    const cpZ = startIsland.radius * 0.66;
    checkpoint.islandIndex = 0;
    checkpoint.x = startIsland.cx;
    checkpoint.z = startIsland.cz + cpZ;
    checkpoint.y = islandSurfaceY(startIsland, 0, cpZ);

    hero.group.position.copy(player.pos);
    hero.group.rotation.y = 0;
    hero.setVisible(true);
    hero.reset();
    hero.play('idle', { force: true });
  }

  function resetRunState() {
    world.resetMotes();
    world.resetHazards();
    motesCollected = 0;
    if (chapter === 'aswan') resetAswanRunState();
    if (chapter === 'cairo') resetGizaRunState();
    if (chapter === 'nile' && nileLevel) nileLevel.reset();
    if (chapter === 'muizz') resetMuizzRunState();
    maxDistance = 0;
    streak = 0;
    streakTimer = 0;
    runTime = 0;
    player.maxHp = maxHpForDifficulty();
    player.hp = player.maxHp;
    updateHearts();
    invulnerable = 1.0;
    shake = 0;
    jumpBuffer = 0;
    coyote = 0;
    hasSeenWispMessage = false;
    hasShownOpeningToast = false;
    gateWarned = false;
    hasShownBossHint = false;
    midLaughPlayed = false;
    sofiLaugh400Played = false;
    rashidaBleatCooldown = 0;
    bakkarCallLastM = 0;
    bakkarFarCallArmed = true;
    bakkarCallSoundCooldown = 0;
    touchJumpHeld = false;
    joystick.x = joystick.y = 0;
    joystick.pointerId = null;
    ui.joystickStick.style.transform = '';
    ui.jumpBtn.classList.remove('pressed');
    pressed.clear();
    clearTransientUi();
    resetPlayerToStart();
    if (rashidaShouldShow()) rashida.reset(player.pos.x, player.pos.y, player.pos.z, player.heading);
    syncRashidaVisibility();
    shownDistance = -1;
    shownMotes = -1;
    shownProgress = -1;
    if (ui.moteTotal) ui.moteTotal.textContent = `/ ${chapterTotalMotes()}`;
    updateHud(true);

    cam.lastLookTime = -99;
    cam.pitch = 0.22;
    cam.targetPitch = 0.24;
    cam.yaw = 0.32;
    cam.targetYaw = 0;
    if (chapter === 'muizz') {
      cam.yaw = 0;
      cam.targetYaw = 0;
      cam.pitch = 0.24;
      cam.targetPitch = 0.24;
      cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
    }
  }

  function disposeAswanLevel() {
    if (aswanLevel && typeof aswanLevel.dispose === 'function') {
      try { aswanLevel.dispose(); } catch (e) { console.warn('Aswan dispose failed', e); }
    }
    aswanLevel = null;
    if (aswanMoteGroup) {
      scene.remove(aswanMoteGroup);
      aswanMoteGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
      aswanMoteGroup = null;
      aswanMoteMeshes = [];
    }
  }

  function disposeNileLevel() {
    nileLoadToken++;
    if (nileLevel && typeof nileLevel.dispose === 'function') {
      try { nileLevel.dispose(); } catch (e) { console.warn('Nile dispose failed', e); }
    }
    nileLevel = null;
  }

  function disposeGizaLevel() {
    if (gizaLevel && typeof gizaLevel.dispose === 'function') {
      try { gizaLevel.dispose(); } catch (e) { console.warn('Giza dispose failed', e); }
    }
    gizaLevel = null;
    if (gizaMoteGroup) {
      scene.remove(gizaMoteGroup);
      gizaMoteGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
      gizaMoteGroup = null;
      gizaMoteMesh = null;
      gizaMoteVisible = [];
      gizaMoteMeshes = [];
    }
  }

  function applyChapterVisuals() {
    const titleMuizz = state === 'title' && chapter === 'muizz' && !muizzLevel;
    const isAswan = chapter === 'aswan' && !!aswanLevel;
    const isGiza = chapter === 'cairo' && !!gizaLevel;
    const isNile = chapter === 'nile' && !!nileLevel;
    const isMuizz = chapter === 'muizz' && !!muizzLevel;
    if (world.root) world.root.visible = !(isAswan || isGiza || isNile || isMuizz || titleMuizz);
    if (aswanLevel && aswanLevel.root) aswanLevel.root.visible = isAswan;
    if (gizaLevel && gizaLevel.root) gizaLevel.root.visible = isGiza;
    if (nileLevel && nileLevel.root) nileLevel.root.visible = isNile;
    if (muizzLevel && muizzLevel.root) muizzLevel.root.visible = isMuizz;
    if (aswanMoteGroup) aswanMoteGroup.visible = isAswan;
    if (gizaMoteGroup) gizaMoteGroup.visible = isGiza;
    if (muizzMoteGroup) muizzMoteGroup.visible = isMuizz;
    if (titleMuizz) {
      // Show a static Al-Muizz backdrop under the transparent canvas instead of
      // rendering the 2.4M-triangle street; the hero and Rashida stay live 3D sprites.
      if (titleBackdrop && !titleBackdropImageSet) {
        titleBackdrop.style.backgroundImage = `url("${import.meta.env.BASE_URL}assets/muizz-title.webp")`;
        titleBackdropImageSet = true;
      }
      document.body.classList.add('has-title-backdrop');
      atmosphere.setBackdrop(true);
      scene.background = null;
      scene.fog = null;
    } else {
      document.body.classList.remove('has-title-backdrop');
      atmosphere.setBackdrop(false);
      const sky = isAswan ? SCENE_SKY.aswan
        : isGiza ? SCENE_SKY.cairo
        : isNile ? SCENE_SKY.nile
        : isMuizz ? SCENE_SKY.muizz
        : SCENE_SKY.skyway;
      scene.background = sky.background;
      scene.fog = sky.fog;
    }
    syncRashidaVisibility();
    hero.group.scale.setScalar(1);
    hero.setNileMode(isNile);
    if (state === 'title') renderer.shadowMap.needsUpdate = true;
  }

  // Upload the level's textures and build its shader programs while the loading
  // toast is still up, so the first playable frame doesn't stall on them.
  const warmedTextures = new WeakSet();
  function warmUpLevel(level) {
    try {
      const list = level && level.textures;
      if (Array.isArray(list)) {
        for (const tex of list) {
          if (!tex || warmedTextures.has(tex)) continue;
          renderer.initTexture(tex);
          warmedTextures.add(tex);
        }
      }
      renderer.compile(scene, camera);
    } catch (err) {
      console.warn('Level warm-up skipped:', err);
    }
  }

  async function loadAswanChapter() {
    const token = ++aswanLoadToken;
    if (aswanLevel) { applyChapterVisuals(); return true; }
    try {
      showToast('Loading Aswan...', 'gold', 1200);
      const level = await Aswan.createAswan(scene, import.meta.env.BASE_URL + 'aswan/', { difficulty });
      if (token !== aswanLoadToken) { try { level.dispose(); } catch {} return false; }
      if (chapter !== 'aswan') { try { level.dispose(); } catch {} return false; }
      aswanLevel = level;
      makeAswanMoteVisuals();
      resetAswanRunState();
      applyChapterVisuals();
      return true;
    } catch (err) {
      console.error('Failed to load Aswan:', err);
      if (token === aswanLoadToken && chapter === 'aswan') {
        chapter = 'skyway';
        storageSet(STORAGE_CHAPTER, 'skyway');
        applyChapterVisuals();
        syncChapterUi();
        showToast('Aswan failed to load. Tap Aswan to retry.', 'warn', 3200);
      }
      return false;
    }
  }

  function writeMuizzMote(i, visible) {
    if (!muizzMoteMesh) return;
    const m = Muizz.motes[i];
    if (!m) return;
    muizzMoteDummy.position.set(m.x, m.y, m.z);
    muizzMoteDummy.rotation.set(0, 0, 0);
    muizzMoteDummy.scale.setScalar(visible ? 1 : 0.0001);
    muizzMoteDummy.updateMatrix();
    muizzMoteMesh.setMatrixAt(i, muizzMoteDummy.matrix);
  }

  function animateMuizzMotes(elapsed) {
    if (!muizzMoteMesh) return;
    const n = Muizz.motes.length;
    for (let i = 0; i < n; i++) {
      if (!muizzMoteVisible[i]) continue;
      const m = Muizz.motes[i];
      muizzMoteDummy.position.set(m.x, m.y + Math.sin(elapsed * 2.2 + i * 0.35) * 0.09, m.z);
      muizzMoteDummy.rotation.set(0, elapsed * 2.6 + i * 0.45, 0);
      muizzMoteDummy.scale.setScalar(1);
      muizzMoteDummy.updateMatrix();
      muizzMoteMesh.setMatrixAt(i, muizzMoteDummy.matrix);
    }
    muizzMoteMesh.instanceMatrix.needsUpdate = true;
  }

  function makeMuizzMoteVisuals() {
    if (muizzMoteMesh) {
      scene.remove(muizzMoteMesh);
      muizzMoteMesh.geometry?.dispose?.();
      muizzMoteMesh.material?.dispose?.();
      muizzMoteMesh = null;
    }
    muizzMoteGroup = null;
    muizzMoteVisible = [];
    const n = Muizz.motes.length;
    const geo = new THREE.CylinderGeometry(0.21, 0.21, 0.065, 16);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffd15a,
      emissive: 0xff9d1c,
      emissiveIntensity: 0.6,
      metalness: 0.65,
      roughness: 0.3,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    mesh.name = 'muizz-coins';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    muizzMoteMesh = mesh;
    muizzMoteGroup = mesh;
    for (let i = 0; i < n; i++) {
      muizzMoteVisible[i] = true;
      writeMuizzMote(i, true);
    }
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
  }

  function resetMuizzRunState() {
    muizzRun = Muizz.newMuizzRun();
    muizzMotesCollected = 0;
    muizzRewardsOpened = 0;
    muizzShortcutsUsed = 0;
    muizzFinishArmed = false;
    if (muizzLevel && typeof muizzLevel.resetRewards === 'function') muizzLevel.resetRewards();
    if (muizzMoteMesh) {
      for (let i = 0; i < Muizz.motes.length; i++) {
        muizzMoteVisible[i] = true;
        writeMuizzMote(i, true);
      }
      muizzMoteMesh.instanceMatrix.needsUpdate = true;
    }
    if (ui.muizzWarn) ui.muizzWarn.classList.remove('show');
  }

  function disposeMuizzLevel() {
    muizzLoadToken++;
    if (ui.muizzWarn) ui.muizzWarn.classList.remove('show');
    if (muizzLevel && typeof muizzLevel.dispose === 'function') {
      try { muizzLevel.dispose(); } catch (e) { console.warn('Muizz dispose failed', e); }
    }
    muizzLevel = null;
    muizzRun = null;
    if (muizzMoteMesh) {
      scene.remove(muizzMoteMesh);
      muizzMoteMesh.geometry?.dispose?.();
      muizzMoteMesh.material?.dispose?.();
      muizzMoteMesh = null;
    }
    muizzMoteGroup = null;
    muizzMoteVisible = [];
  }

  async function loadMuizzChapter() {
    const token = ++muizzLoadToken;
    if (muizzLevel) { applyChapterVisuals(); return true; }
    try {
      showToast('Loading Al-Muizz Street...', 'gold', 1200);
      const level = await Muizz.createMuizz(scene, import.meta.env.BASE_URL + 'assets/Muizz_Street_Optimized.glb');
      if (token !== muizzLoadToken) {
        try { level.dispose(); } catch {}
        // A stale load may have overwritten the current chapter's sky/fog.
        applyChapterVisuals();
        return false;
      }
      if (chapter !== 'muizz') {
        try { level.dispose(); } catch {}
        applyChapterVisuals();
        return false;
      }
      muizzLevel = level;
      makeMuizzMoteVisuals();
      resetMuizzRunState();
      applyChapterVisuals();
      return true;
    } catch (err) {
      console.error('Failed to load Muizz:', err);
      if (token === muizzLoadToken && chapter === 'muizz') {
        chapter = 'skyway';
        storageSet(STORAGE_CHAPTER, 'skyway');
        applyChapterVisuals();
        syncChapterUi();
        showToast('Muizz Street failed to load. Tap it to retry.', 'warn', 3200);
      }
      return false;
    }
  }

  async function loadGizaChapter() {
    const token = ++gizaLoadToken;
    if (gizaLevel) { applyChapterVisuals(); return true; }
    try {
      showToast('Loading Giza...', 'gold', 1200);
      const level = await Giza.createCairo(scene, import.meta.env.BASE_URL + 'cairo/');
      if (token !== gizaLoadToken) { try { level.dispose(); } catch {} return false; }
      if (chapter !== 'cairo') { try { level.dispose(); } catch {} return false; }
      gizaLevel = level;
      makeGizaMoteVisuals();
      resetGizaRunState();
      applyChapterVisuals();
      warmUpLevel(level);
      return true;
    } catch (err) {
      console.error('Failed to load Giza:', err);
      if (token === gizaLoadToken && chapter === 'cairo') {
        chapter = 'aswan';
        storageSet(STORAGE_CHAPTER, 'aswan');
        applyChapterVisuals();
        syncChapterUi();
        showToast('Giza failed to load. Tap Giza to retry.', 'warn', 3200);
      }
      return false;
    }
  }

  async function loadNileChapter() {
    const token = ++nileLoadToken;
    if (nileLevel) {
      try { await nileLevel.setHero(selectedHero); } catch {}
      applyChapterVisuals();
      return true;
    }
    try {
      showToast('Loading Nile River...', 'gold', 1200);
      const level = await Nile.createNile(scene, import.meta.env.BASE_URL + 'assets/', { difficulty, heroId: selectedHero });
      if (token !== nileLoadToken) { try { level.dispose(); } catch {} return false; }
      if (chapter !== 'nile') { try { level.dispose(); } catch {} return false; }
      nileLevel = level;
      applyChapterVisuals();
      syncChapterUi();
      return true;
    } catch (err) {
      console.error('Failed to load Nile River:', err);
      if (token === nileLoadToken && chapter === 'nile') {
        chapter = 'skyway';
        storageSet(STORAGE_CHAPTER, 'skyway');
        applyChapterVisuals();
        syncChapterUi();
        showToast('Nile River failed to load. Tap it to retry.', 'warn', 3200);
      }
      return false;
    }
  }

  async function setChapter(next, { persist = true, syncUi = true } = {}) {
    if (next === 'aswan' && !Aswan.isAswanUnlocked()) {
      showToast('Complete Skyway to unlock Aswan.', 'warn', 2200);
      syncChapterUi();
      return false;
    }
    if (next === 'cairo' && !Giza.isCairoUnlocked()) {
      showToast('Complete Aswan to unlock Giza.', 'warn', 2200);
      syncChapterUi();
      return false;
    }
    const previewTitle = state === 'title';
    const token = ++chapterSwitchToken;
    if (next !== 'muizz' && (muizzLevel || muizzLoadToken)) disposeMuizzLevel();
    chapter = next;
    if (persist) storageSet(STORAGE_CHAPTER, chapter);
    syncChapterUi();
    applyChapterVisuals();
    if (previewTitle) {
      // Menu perf: don't load heavy GLB/maps while the player is only browsing the menu.
      // The selected map loads lazily when the run actually starts.
      if (chapter !== 'muizz') { muizzLoadToken++; /* keep muizz disposed above */ }
      if (chapter !== 'aswan' && (aswanLevel || aswanLoadToken)) disposeAswanLevel();
      if (chapter !== 'cairo' && (gizaLevel || gizaLoadToken)) disposeGizaLevel();
      if (chapter !== 'nile' && (nileLevel || nileLoadToken)) disposeNileLevel();
      applyChapterVisuals();
      // Keep preview switch light: no full world reset/audio work on menu selection.
      cam.yaw = 0.18;
      cam.targetYaw = 0.18;
      cam.pitch = 0.2;
      cam.targetPitch = 0.2;
      cam.dist = 8.5;
      cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
      if (syncUi) syncChapterUi();
      return true;
    }
    if (chapter === 'aswan') {
      const ok = await loadAswanChapter();
      if (token !== chapterSwitchToken) return false;
      if (!ok) return false;
    } else if (chapter === 'cairo') {
      const ok = await loadGizaChapter();
      if (token !== chapterSwitchToken) return false;
      if (!ok) return false;
    } else if (chapter === 'nile') {
      const ok = await loadNileChapter();
      if (token !== chapterSwitchToken) return false;
      if (!ok) return false;
    } else if (chapter === 'muizz') {
      const ok = await loadMuizzChapter();
      if (token !== chapterSwitchToken) return false;
      if (!ok) return false;
    } else {
      aswanLoadToken++; // invalidate stale loads
      gizaLoadToken++;
      nileLoadToken++;
      muizzLoadToken++;
    }
    if (token !== chapterSwitchToken) return false;
    applyChapterVisuals();
    resetRunState();
    syncChapterUi();
    applyMusicForContext();
    applyAmbienceForContext();
    return true;
  }

  let runStarting = false;

  async function startRun() {
    if (runStarting) return;
    runStarting = true;
    try {
      audio.ensure();
      // Preload only the selected hero when the run actually starts (keeps menu light).
      hero.preloadHero(selectedHero).catch(() => {});
      if (chapter === 'aswan' && !aswanLevel) {
        const ok = await loadAswanChapter();
        if (!ok) return;
      }
      if (chapter === 'cairo' && !gizaLevel) {
        const ok = await loadGizaChapter();
        if (!ok) return;
      }
      if (chapter === 'nile' && !nileLevel) {
        const ok = await loadNileChapter();
        if (!ok) return;
      }
      if (chapter === 'muizz' && !muizzLevel) {
        const ok = await loadMuizzChapter();
        if (!ok) return;
      }
      setScreen(ui.settingsScreen, false);
      audio.setPaused(false);
      clearTransientUi();
      resetRunState();
      winRevealTimer = 0;
      setScreen(ui.startScreen, false);
      setScreen(ui.pauseScreen, false);
      setScreen(ui.winScreen, false);
      setBodyState('playing');
      applyChapterVisuals();
      audio.startRun();
      window.clearTimeout(tutorialTimer);
      tutorialTimer = window.setTimeout(
        () => {
          if (state === 'playing') ui.tutorial.classList.add('dim');
        },
        touchDevice || document.body.classList.contains('is-touch') ? 8000 : 9500,
      );
      window.clearTimeout(toastTimer);
    } finally {
      runStarting = false;
    }
  }

  function pauseRun() {
    if (state !== 'playing') return;
    setBodyState('paused');
    pressed.clear();
    joystick.x = joystick.y = 0;
    joystick.pointerId = null;
    ui.joystickStick.style.transform = '';
    touchJumpHeld = false;
    ui.jumpBtn.classList.remove('pressed');
    ui.pauseDist.textContent = `${Math.floor(maxDistance)} m`;
    ui.pauseMotes.textContent = `${chapterCollected()} / ${chapterTotalMotes()}`;
    ui.pauseTime.textContent = formatTime(runTime);
    setScreen(ui.pauseScreen, true);
    audio.setPaused(true);
    audio.click();
  }

  function resumeRun() {
    if (state !== 'paused') return;
    setScreen(ui.pauseScreen, false);
    setBodyState('playing');
    cam.lastLookTime = elapsed;
    audio.setPaused(false);
    audio.click();
  }

  function goTitle() {
    clearTransientUi();
    setScreen(ui.settingsScreen, false);
    audio.setPaused(false);
    audio.stopMusic();
    audio.stopAmbienceTrack();
    audio.stopRunLoop();
    // Free loaded map assets before showing the menu (keeps menu fast/light).
    if (muizzLevel || muizzLoadToken) disposeMuizzLevel();
    if (aswanLevel || aswanLoadToken) disposeAswanLevel();
    if (gizaLevel || gizaLoadToken) disposeGizaLevel();
    if (nileLevel || nileLoadToken) disposeNileLevel();
    winRevealTimer = 0;
    setScreen(ui.pauseScreen, false);
    setScreen(ui.winScreen, false);
    setScreen(ui.startScreen, true);
    setBodyState('title');
    resetRunState();
    applyChapterVisuals();
    ui.tutorial.classList.remove('dim');
    syncChapterUi();
    if (chapter === 'muizz') {
      // Match the frozen pose used to capture the Al-Muizz title backdrop.
      cam.yaw = 0.18;
      cam.targetYaw = 0.18;
      cam.pitch = 0.2;
      cam.targetPitch = 0.2;
      cam.dist = 8.5;
    } else {
      cam.yaw = 0.36;
      cam.targetYaw = 0.36;
      cam.pitch = 0.21;
      cam.targetPitch = 0.21;
    }
    cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
  }

  function triggerWin() {
    if (state !== 'playing') return;
    maxDistance = chapterLength();
    if (chapter !== 'nile') {
      const g = (chapter === 'muizz' && muizzLevel) ? { ok:true, y: muizzLevel.groundAt(player.pos.x, player.pos.z), surfaceY: muizzLevel.groundAt(player.pos.x, player.pos.z), type:'muizz' } : (chapter === 'cairo') ? gizaGroundAt(player.pos.x, player.pos.z, 0.28) : (chapter === 'aswan') ? aswanGroundAt(player.pos.x, player.pos.z, 0.28) : sampleGround(world.islands, player.pos.x, player.pos.z, 0.28);
      if (g) {
        player.pos.y = g.y;
        player.grounded = true;
      }
    }
    player.vel.set(0, 0, 0);
    player.speed = 0;
    player.heading = 0;
    hero.group.rotation.y = 0;
    invulnerable = 999;
    ui.tutorial.classList.add('dim');
    window.clearTimeout(toastTimer);
    ui.toast.classList.remove('show');
    updateHud();
    setBodyState('won');
    setScreen(ui.pauseScreen, false);
    winRevealTimer = 2.8;
    cam.targetPitch = 0.24;
    cam.dist = 9.2;
    audio.setPaused(false);
    audio.pauseMusic();
    audio.pauseAmbienceTrack();
    audio.stopRunLoop();
    audio.win();
    if (selectedHero === 'bobo') {
      audio.playSfx(BOBO_LAUGH_SRC, { volume: 0.6 });
    } else if (selectedHero === 'girl') {
      audio.playSfx(SOFI_LAUGH_SRC, { volume: 0.8 });
    } else {
      audio.victoryLaugh(selectedHero);
    }
    if (chapter === 'skyway') {
      Aswan.onSkywayVictory();
      world.burst(world.gateCenter, '#ffd78c', '#fff7e6', 46, 6.2);
      world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 1.4, player.pos.z), '#ffcf8a', '#ffe9c6', 24, 3.6);
    } else if (chapter === 'aswan') {
      Giza.onCairoVictory();
      world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 1.4, player.pos.z), '#ffd27a', '#fff3c9', 28, 4.2);
    } else {
      world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 1.4, player.pos.z), '#ffd27a', '#fff3c9', 28, 4.2);
    }
    shake = 0.18;
    hero.play('win', { force: true });
  }

  function triggerGameOver(reason = 'You ran out of health') {
    if (state !== 'playing') return;
    player.vel.set(0,0,0);
    player.speed = 0;
    invulnerable = 999;
    ui.tutorial.classList.add('dim');
    window.clearTimeout(toastTimer);
    ui.toast.classList.remove('show');
    setBodyState('won');
    const kicker = ui.winCard ? ui.winCard.querySelector('.win-kicker') : null;
    const h2 = ui.winCard ? ui.winCard.querySelector('h2') : null;
    if (kicker) kicker.textContent = 'Game Over';
    if (h2) h2.innerHTML = 'Game<br><em>Over</em>';
    ui.winDist.textContent = `${Math.floor(maxDistance)} m`;
    ui.winMotes.textContent = `${chapterCollected()} / ${chapterTotalMotes()}`;
    ui.winTime.textContent = formatTime(runTime);
    ui.winCopy.textContent = reason;
    ui.winBest.classList.add('neutral');
    ui.winBest.textContent = 'Try again - 3 hits and you are out.';
    if (ui.nextChapterBtn) ui.nextChapterBtn.classList.add('hidden');
    hero.play('loss', { force: true });
    audio.playSfx(FALL_LOSE_SRC, { volume: 0.75 });
    setScreen(ui.winScreen, true);
  }

  function showWinScreen() {
    const prev = getBest(chapter);
    const distanceScore = Math.min(Math.round(chapterLength()), Math.round(maxDistance));
    const collected = chapterCollected();
    const total = chapterTotalMotes();
    const newDistanceBest = distanceScore > prev.d;
    const newMotesBest = collected > prev.m;
    const k = bestKeysFor(chapter);
    storageSet(k.d, Math.max(prev.d, distanceScore));
    storageSet(k.m, Math.max(prev.m, collected));
    refreshBestBadge();
    ui.winDist.textContent = `${distanceScore} m`;
    ui.winMotes.textContent = `${collected} / ${total}`;
    ui.winTime.textContent = formatTime(runTime);
    const ratio = total > 0 ? collected / total : 0;
    const kicker = ui.winCard ? ui.winCard.querySelector('.win-kicker') : null;
    const h2 = ui.winCard ? ui.winCard.querySelector('h2') : null;
    if (chapter === 'cairo') {
      if (ratio >= 0.9) ui.winCopy.textContent = 'You carried the sun motes across Giza. The pyramids glow in golden light.';
      else if (ratio >= 0.55) ui.winCopy.textContent = 'The desert path is yours. A few sun motes still shimmer behind you for another run.';
      else ui.winCopy.textContent = 'You reached the pyramids. Return to gather more sun motes across the desert.';
      if (kicker) kicker.textContent = 'Chapter III Complete';
      if (h2) h2.innerHTML = 'Giza<br><em>welcomes you.</em>';
    } else if (chapter === 'aswan') {
      if (ratio >= 0.9) ui.winCopy.textContent = 'You carried the sun motes across the Nile. Abu Simbel glows ahead in golden light.';
      else if (ratio >= 0.55) ui.winCopy.textContent = 'The Nile path is yours. A few sun motes still shimmer behind you for another run.';
      else ui.winCopy.textContent = 'You reached Abu Simbel. Return to gather more sun motes along the river islands.';
      if (kicker) kicker.textContent = 'Chapter II Complete';
      if (h2) h2.innerHTML = 'The Nile<br><em>welcomes you.</em>';
    } else if (chapter === 'muizz') {
      if (ratio >= 0.9) ui.winCopy.textContent = 'You crossed Al-Muizz Street and reached Al-Hakim Mosque. The old city glows with every gold coin.';
      else if (ratio >= 0.55) ui.winCopy.textContent = 'Al-Hakim Mosque welcomes you. Side lanes still hide treasure chests and gold coins for another run.';
      else ui.winCopy.textContent = 'You reached Al-Hakim Mosque. Explore the side lanes and gather more gold coins next time.';
      if (kicker) kicker.textContent = 'Chapter V Complete';
      if (h2) h2.innerHTML = 'Al-Muizz<br><em>welcomes you.</em>';
    } else {
      if (ratio >= 0.9) ui.winCopy.textContent = 'Every mote of evening light followed you home. The sky feels a little brighter now.';
      else if (ratio >= 0.55) ui.winCopy.textContent = 'Evening opens into a wider sky. You carried most of the lost light safely through the gate.';
      else ui.winCopy.textContent = 'Evening opens into a wider sky. There are still sun motes adrift - come back and gather a few more.';
      if (kicker) kicker.textContent = 'Journey Complete';
      if (h2) h2.innerHTML = 'You reached<br><em>the far sky.</em>';
    }
    const winUnit = (chapter === 'muizz' || chapter === 'nile') ? 'coins' : 'motes';
    if (newDistanceBest || newMotesBest) {
      ui.winBest.classList.remove('neutral');
      const parts = [];
      if (newDistanceBest) parts.push(`New best distance: ${distanceScore} m`);
      if (newMotesBest) parts.push(`${collected} ${winUnit}`);
      ui.winBest.textContent = parts.join('  |  ');
    } else {
      ui.winBest.classList.add('neutral');
      ui.winBest.textContent = `Personal best: ${Math.round(prev.d)} m / ${prev.m} ${winUnit}`;
    }
    if (ui.nextChapterBtn) {
      const showNext = (chapter === 'skyway' && Aswan.isAswanUnlocked()) || (chapter === 'aswan' && Giza.isCairoUnlocked());
      ui.nextChapterBtn.classList.toggle('hidden', !showNext);
      const span = ui.nextChapterBtn.querySelector('span');
      if (span) span.textContent = chapter === 'aswan' ? 'Next chapter: Giza' : 'Next chapter: Aswan';
    }
    syncChapterUi();
    setScreen(ui.winScreen, true);
  }

  // ----------------------------- Input -----------------------------
  const MOVE_KEYS = new Set([
    'KeyW',
    'KeyA',
    'KeyS',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]);

  window.addEventListener('keydown', (e) => {
    if (MOVE_KEYS.has(e.code) || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (state === 'playing') pauseRun();
      else if (state === 'paused') resumeRun();
      return;
    }

    if (e.code === 'Enter') {
      if (state === 'title') { void startRun(); }
      else if (state === 'paused') resumeRun();
      else if (state === 'won') { void startRun(); }
      return;
    }

    if (e.code === 'KeyR' && (state === 'paused' || state === 'won')) {
      void startRun();
      return;
    }

    if (e.code === 'Space') {
      if (state === 'title') {
        void startRun();
        return;
      }
      if (state === 'won' && winRevealTimer <= 0) {
        void startRun();
        return;
      }
      if (state === 'playing') {
        pressed.add('Space');
        jumpBuffer = 0.16;
      }
      return;
    }

    if (MOVE_KEYS.has(e.code)) {
      pressed.add(e.code);
      if (state === 'won' && winRevealTimer <= 0) {
        // ignored — wait for the overlay button
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      pressed.delete('Space');
      e.preventDefault();
    }
    if (MOVE_KEYS.has(e.code)) pressed.delete(e.code);
  });

  function clearInputs() {
    pressed.clear();
    joystick.x = joystick.y = 0;
    joystick.pointerId = null;
    ui.joystickStick.style.transform = '';
    touchJumpHeld = false;
    ui.jumpBtn.classList.remove('pressed');
  }

  window.addEventListener('blur', clearInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearInputs();
      if (state === 'playing') pauseRun();
    }
  });

  // Pointer look on the 3D canvas
  const canvas = renderer.domElement;
  let lookPointerId = null;
  let lookLastX = 0;
  let lookLastY = 0;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing' && state !== 'paused') return;
    if (state === 'playing' && lookPointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lookPointerId = e.pointerId;
    lookLastX = e.clientX;
    lookLastY = e.clientY;
    document.body.classList.add('is-looking');
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookPointerId || state !== 'playing') return;
    const dx = e.clientX - lookLastX;
    const dy = e.clientY - lookLastY;
    lookLastX = e.clientX;
    lookLastY = e.clientY;
    const sensitivity = e.pointerType === 'touch' ? 0.0052 : 0.0039;
    cam.targetYaw -= dx * sensitivity;
    cam.targetPitch = clamp(cam.targetPitch + dy * sensitivity * 0.72, 0.04, 0.95);
    cam.lastLookTime = elapsed;
  });

  function endLook(e) {
    if (e.pointerId !== lookPointerId) return;
    lookPointerId = null;
    document.body.classList.remove('is-looking');
  }
  canvas.addEventListener('pointerup', endLook);
  canvas.addEventListener('pointercancel', endLook);
  canvas.addEventListener('lostpointercapture', endLook);

  // Joystick
  function updateJoystick(e) {
    const rect = ui.joystickBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const maxTravel = rect.width * 0.285;
    const len = Math.hypot(dx, dy);
    if (len > maxTravel) {
      dx = (dx / len) * maxTravel;
      dy = (dy / len) * maxTravel;
    }
    ui.joystickStick.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const nx = dx / maxTravel;
    const ny = dy / maxTravel;
    const mag = clamp(Math.hypot(nx, ny), 0, 1);
    const dead = 0.1;
    if (mag < dead) {
      joystick.x = 0;
      joystick.y = 0;
    } else {
      const scaled = (mag - dead) / (1 - dead);
      joystick.x = (nx / mag) * scaled;
      joystick.y = (-ny / mag) * scaled;
    }
  }

  function releaseJoystick(e) {
    if (joystick.pointerId !== e.pointerId) return;
    joystick.pointerId = null;
    joystick.x = 0;
    joystick.y = 0;
    ui.joystickStick.style.transform = '';
  }

  ui.joystickBase.addEventListener('pointerdown', (e) => {
    if (state !== 'playing') return;
    if (joystick.pointerId !== null) return;
    joystick.pointerId = e.pointerId;
    try {
      ui.joystickBase.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    updateJoystick(e);
    e.preventDefault();
    e.stopPropagation();
  });
  ui.joystickBase.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joystick.pointerId) return;
    updateJoystick(e);
    e.preventDefault();
  });
  ui.joystickBase.addEventListener('pointerup', releaseJoystick);
  ui.joystickBase.addEventListener('pointercancel', releaseJoystick);
  ui.joystickBase.addEventListener('lostpointercapture', releaseJoystick);

  // Jump button
  function pressJump(e) {
    if (state !== 'playing') return;
    touchJumpHeld = true;
    jumpBuffer = 0.16;
    ui.jumpBtn.classList.add('pressed');
    try {
      ui.jumpBtn.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.preventDefault();
  }
  function releaseJump() {
    touchJumpHeld = false;
    ui.jumpBtn.classList.remove('pressed');
  }
  ui.jumpBtn.addEventListener('pointerdown', pressJump);
  ui.jumpBtn.addEventListener('pointerup', releaseJump);
  ui.jumpBtn.addEventListener('pointercancel', releaseJump);
  ui.jumpBtn.addEventListener('lostpointercapture', releaseJump);

  // Upgrade to touch controls if any touch is detected on a hybrid device.
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch' && !document.body.classList.contains('is-touch')) {
        document.body.classList.add('is-touch');
      }
    },
    { capture: true, passive: true },
  );

  // Chapter selection
  ui.chapterCards.forEach((card) => {
    card.addEventListener('click', async (e) => {
      e.currentTarget.blur();
      const next = card.dataset.chapter;
      if (!next || ui._chapterSwitching) return;
      if (next === 'aswan' && !Aswan.isAswanUnlocked()) {
        audio.click();
        showToast('Complete Skyway first to unlock Aswan.', 'warn', 2200);
        syncChapterUi();
        return;
      }
      if (next === 'cairo' && !Giza.isCairoUnlocked()) {
        audio.click();
        showToast('Complete Aswan first to unlock Giza.', 'warn', 2200);
        syncChapterUi();
        return;
      }
      // Instant UI feedback (no heavy work before paint).
      ui.chapterCards.forEach((c) => {
        const on = c.dataset.chapter === next;
        c.classList.toggle('selected', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      ui._chapterSwitching = true;
      const t0 = performance.now();
      try {
        // Let the selection paint first, then do the light chapter switch.
        await new Promise((r) => requestAnimationFrame(() => r()));
        audio.click();
        await setChapter(next, { persist: true, syncUi: false });
      } finally {
        ui._chapterSwitching = false;
        const ms = Math.round(performance.now() - t0);
        window.__MENU_PERF__ = { ...(window.__MENU_PERF__ || {}), chapterSelectMs: ms, chapter: next };
        console.info('[perf] chapter select:', next, ms + 'ms');
      }
    });
  });

  if (ui.nextChapterBtn) {
    ui.nextChapterBtn.addEventListener('click', async (e) => {
      e.currentTarget.blur();
      audio.click();
      if (chapter === 'aswan') {
        if (!Giza.isCairoUnlocked()) { showToast('Complete Aswan first to unlock Giza.', 'warn', 2200); return; }
        await setChapter('cairo', { persist: true });
        void startRun();
        return;
      }
      if (!Aswan.isAswanUnlocked()) {
        showToast('Complete Skyway first to unlock Aswan.', 'warn', 2200);
        return;
      }
      await setChapter('aswan', { persist: true });
      void startRun();
    });
  }

  // Buttons
  ui.startBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    void startRun();
  });
  ui.resumeBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    resumeRun();
  });
  ui.restartBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    void startRun();
  });
  ui.againBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    void startRun();
  });
  ui.titleBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    goTitle();
  });
  ui.pauseBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    if (state === 'playing') pauseRun();
  });
  let touchControlsEnabled = storageGet(STORAGE_TOUCH_CONTROLS, '1') !== '0';
  function applyTouchControlsSetting() {
    document.body.classList.toggle('hide-touch-controls', !touchControlsEnabled);
    if (ui.settingsTouchControlsBtn) {
      ui.settingsTouchControlsBtn.textContent = touchControlsEnabled ? 'On' : 'Off';
      ui.settingsTouchControlsBtn.setAttribute('aria-pressed', touchControlsEnabled ? 'true' : 'false');
      ui.settingsTouchControlsBtn.classList.toggle('off', !touchControlsEnabled);
    }
  }
  applyTouchControlsSetting();

  function syncSettingsUi() {
    if (ui.settingsMuteBtn) {
      const muted = audio.isMuted();
      ui.settingsMuteBtn.textContent = muted ? 'Off' : 'On';
      ui.settingsMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      ui.settingsMuteBtn.classList.toggle('off', muted);
    }
    if (ui.musicVolume) ui.musicVolume.value = String(Math.round(MAP_MUSIC_VOLUME * 100));
    if (ui.ambienceVolume) ui.ambienceVolume.value = String(Math.round(MAP_AMBIENCE_VOLUME * 100));
    if (ui.difficultyButtons && ui.difficultyButtons.length) {
      ui.difficultyButtons.forEach((btn) => {
        const d = btn.dataset.difficulty;
        const sel = d === difficulty;
        btn.classList.toggle('selected', sel);
        btn.setAttribute('aria-pressed', sel ? 'true' : 'false');
      });
    }
    applyTouchControlsSetting();
  }

  let settingsPrevState = null;
  function openSettings() {
    audio.ensure();
    settingsPrevState = state;
    syncSettingsUi();
    setScreen(ui.settingsScreen, true);
    if (state === 'playing') {
      // pause without showing pause screen
      setBodyState('paused');
      pressed.clear();
      joystick.x = joystick.y = 0; joystick.pointerId = null;
      ui.joystickStick.style.transform = '';
      touchJumpHeld = false; ui.jumpBtn.classList.remove('pressed');
      audio.setPaused(true);
    }
  }

  function closeSettings() {
    setScreen(ui.settingsScreen, false);
    // keep paused if we paused from gameplay; user can resume from pause screen or press resume
    // but we didn't show pause screen. So resume directly.
    if (settingsPrevState === 'playing' && state === 'paused') {
      setBodyState('playing');
      cam.lastLookTime = elapsed;
      audio.setPaused(false);
    }
    settingsPrevState = null;
  }

  ui.soundBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    const muted = audio.toggleMuted();
    document.body.classList.toggle('is-muted', muted);
    ui.soundBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    syncSettingsUi();
    if (!muted) {
      audio.ensure();
      if (state === 'playing') {
        audio.playMusic();
        audio.playAmbienceTrack();
      } else {
        audio.click();
      }
    }
  });

  ui.homeBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    settingsPrevState = null;
    setScreen(ui.settingsScreen, false);
    goTitle();
  });

  ui.settingsBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    if (ui.settingsScreen.classList.contains('hidden')) openSettings();
    else closeSettings();
  });

  ui.settingsCloseBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    closeSettings();
  });

  ui.settingsHomeBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    audio.click();
    settingsPrevState = null;
    setScreen(ui.settingsScreen, false);
    goTitle();
  });

  async function requestLandscapeView() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {}
    try {
      if (screen.orientation && screen.orientation.lock) {
        await screen.orientation.lock('landscape');
        showToast('Landscape mode enabled.', 'gold', 1600);
        return;
      }
    } catch {}
    showToast('If rotation does not lock automatically, turn your phone to landscape.', 'gold', 2600);
  }
  if (ui.rotateBtn) {
    ui.rotateBtn.addEventListener('click', async (e) => {
      e.currentTarget.blur();
      audio.click();
      await requestLandscapeView();
    });
  }

  ui.settingsMuteBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    const muted = audio.toggleMuted();
    document.body.classList.toggle('is-muted', muted);
    ui.soundBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    syncSettingsUi();
    if (!muted) {
      audio.ensure();
      if (state === 'playing') { audio.playMusic(); audio.playAmbienceTrack(); }
    }
  });

  ui.musicVolume.addEventListener('input', (e) => {
    const v = Math.max(0, Math.min(100, Number(e.target.value))) / 100;
    if (chapter === 'cairo' || chapter === 'muizz') {
      audio.setMixVolume(v);
      return;
    }
    const m = currentMusic();
    const scale = m.src === BAKKAR_ASWAN_MUSIC_SRC ? (BAKKAR_ASWAN_MUSIC_VOLUME / MAP_MUSIC_VOLUME) : 1;
    audio.setMusic(m.src, { volume: v * scale, loop: true });
    if (state === 'playing' && !audio.isMuted()) audio.playMusic();
  });

  ui.ambienceVolume.addEventListener('input', (e) => {
    const v = Math.max(0, Math.min(100, Number(e.target.value))) / 100;
    const a = currentAmbience();
    audio.setAmbienceTrack(a.src, { volume: v, loop: true });
    if (state === 'playing' && !audio.isMuted()) audio.playAmbienceTrack();
  });

  ui.settingsTouchControlsBtn.addEventListener('click', (e) => {
    e.currentTarget.blur();
    touchControlsEnabled = !touchControlsEnabled;
    storageSet(STORAGE_TOUCH_CONTROLS, touchControlsEnabled ? '1' : '0');
    applyTouchControlsSetting();
    audio.click();
  });

  if (ui.difficultyButtons && ui.difficultyButtons.length) {
    ui.difficultyButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        const next = btn.dataset.difficulty;
        if (!['beginner', 'medium', 'hard'].includes(next)) return;
        difficulty = next;
        storageSet(STORAGE_DIFFICULTY, difficulty);
        if (aswanLevel && aswanLevel.setBossDifficulty) aswanLevel.setBossDifficulty(difficulty);
        if (nileLevel && nileLevel.setDifficulty) nileLevel.setDifficulty(difficulty);
        syncSettingsUi();
        audio.click();
        // apply immediately for next run / current run health cap
        player.maxHp = maxHpForDifficulty();
        if (state !== 'playing') { player.hp = player.maxHp; updateHearts(); }
        else { player.hp = Math.min(player.hp, player.maxHp); updateHearts(); }
      });
    });
  }

  // ————————————————————————————— Simulation —————————————————————————————
  function readInput() {
    let ix = 0;
    let iy = 0;
    if (pressed.has('KeyD') || pressed.has('ArrowRight')) ix += 1;
    if (pressed.has('KeyA') || pressed.has('ArrowLeft')) ix -= 1;
    if (pressed.has('KeyW') || pressed.has('ArrowUp')) iy += 1;
    if (pressed.has('KeyS') || pressed.has('ArrowDown')) iy -= 1;
    ix += joystick.x;
    iy += joystick.y;
    const len = Math.hypot(ix, iy);
    if (len > 1) {
      ix /= len;
      iy /= len;
    }
    return { x: ix, y: iy, mag: Math.min(1, len) };
  }

  function startJump() {
    player.vel.y = JUMP_SPEED;
    player.grounded = false;
    player.island = null;
    coyote = 0;
    jumpBuffer = 0;
    hero.play('jump', { force: true, restart: true });
    audio.jump();
    world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.1, player.pos.z), '#fff2df', '#d8e8ff', 6, 1.2);
  }

  function doRespawn() {
    const p = checkpoint;
    player.pos.set(p.x, p.y, p.z);
    player.vel.set(0, 0, 0);
    player.grounded = true;
    player.island = chapter === 'skyway' ? world.islands[p.islandIndex] : null;
    player.heading = 0;
    player.headingTarget = 0;
    player.speed = 0;
    invulnerable = 1.9;
    streak = 0;
    streakTimer = 0;
    jumpBuffer = 0;
    coyote = 0;
    shake = 0.12;

    cam.yaw = 0;
    cam.targetYaw = 0;
    cam.pitch = 0.24;
    cam.targetPitch = 0.24;
    cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
    cam.lastLookTime = elapsed;

    hero.setVisible(true);
    hero.reset();
    hero.play('idle', { force: true });
    hero.group.position.copy(player.pos);
    hero.group.rotation.y = 0;

    const flash = 'radial-gradient(circle at 50% 55%, rgba(234,245,255,0.95), rgba(170,206,255,0.4))';
    flashScreen(flash, 0.6, 520);
    audio.stopRunLoop();
    audio.respawn();
    audio.playSfx(FALL_LOSE_SRC, { volume: 0.75 });
    showToast('The wind lifts you back to solid cloud', '', 2100);
  }

  function hurtByBoss(sx, sz, isFire) {
    let nx = player.pos.x - sx;
    let nz = player.pos.z - sz;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len; nz /= len;
    player.vel.x = nx * 7.2 + player.vel.x * 0.15;
    player.vel.z = nz * 7.2 + player.vel.z * 0.15;
    player.vel.y = 6.0;
    player.grounded = false;
    player.island = null;
    coyote = 0;
    jumpBuffer = 0;
    invulnerable = hitInvulnForDifficulty();
    shake = 0.36;
    streak = 0;
    streakTimer = 0;
    // 1 heart on every difficulty (Hard starts with only 2 hearts).
    player.hp = Math.max(0, player.hp - 1);
    updateHearts();
    world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.95, player.pos.z), isFire ? '#ff9a3c' : '#ffb45a', '#7ad3a8', 18, 3.6);
    flashScreen(isFire
      ? 'radial-gradient(circle at 50% 55%, rgba(255,140,50,0.6), rgba(140,50,10,0.24))'
      : 'radial-gradient(circle at 50% 55%, rgba(255,180,90,0.55), rgba(120,60,20,0.22))', 0.5, 420);
    if (selectedHero === 'girl') audio.playSfx(SOFI_HIT_SRC, { volume: 0.85 }); else audio.hit();
    hero.play('collision', { force: true, onEnd: () => { if (state === 'playing') hero.play('idle', { force: true }); } });
    return player.hp <= 0;
  }

  function simulateNile(dt) {
    if (!nileLevel) return;
    const input = readInput();
    const laneDir = input.x > 0.35 ? 1 : input.x < -0.35 ? -1 : 0;
    let laneDelta = 0;
    if (laneDir && laneDir !== nileLaneLatch) laneDelta = laneDir;
    nileLaneLatch = laneDir;
    const jumpNow = pressed.has('Space') || pressed.has('ArrowUp') || pressed.has('KeyW') || touchJumpHeld;
    const doJump = jumpNow && !nileJumpLatch;
    nileJumpLatch = jumpNow;

    const prevScore = nileLevel.score;
    const ev = nileLevel.stepBoat(dt, { laneDelta, jump: doJump }, elapsed);
    player.pos.copy(nileLevel.playerPos);
    player.vel.set(0, 0, -ev.distance);
    player.speed = 0; // seated in the boat, never running
    maxDistance = Math.max(maxDistance, ev.distance);
    cam.targetYaw = 0;
    cam.targetPitch = 0.26;
    audio.stopRunLoop();
    shake = Math.max(shake, ev.hitRock ? 0.35 : 0);

    if (ev.score !== prevScore) {
      audio.collect(ev.score - 1);
      popMoteCard();
      updateHud();
    }
    if (ev.hitMonster && invulnerable <= 0) {
      invulnerable = hitInvulnForDifficulty();
      shake = 0.42;
      streak = 0;
      streakTimer = 0;
      player.hp = Math.max(0, player.hp - 1);
      updateHearts();
      world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.8, player.pos.z), '#7ad3a8', '#d7c27a', 18, 3.6);
      flashScreen('radial-gradient(circle at 50% 55%, rgba(255,180,90,0.55), rgba(40,110,95,0.28))', 0.5, 420);
      if (selectedHero === 'girl') audio.playSfx(SOFI_HIT_SRC, { volume: 0.85 }); else audio.hit();
      audio.playSfx(CROC_SOUND_SRC, { volume: 0.38 });
      hero.play('collision', { force: true, onEnd: () => { if (state === 'playing') hero.play('idle', { force: true }); } });
      if (player.hp <= 0) { triggerGameOver('A river monster knocked you out!'); return; }
      showToast(`River monster hit! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1800);
    }

    // Player rows inside the boat, back to camera, throughout the river.
    if (!ev.finished) {
      if (nileLevel.usesRowingFrames()) {
        // Bakkar's 16 rowing frames already include him, the hull and both oars.
        hero.setVisible(false);
      } else {
        // Other heroes: only the upper body shows above the boat gunwale
        // (boat renderOrder 12 hides the legs); hands rest on the oar handles.
        if (!hero.isLocked() && hero.mode !== 'idle') hero.play('idle', { force: true });
        hero.setVisible(invulnerable <= 0 || invulnerable > 1.2 || Math.sin(elapsed * 34) > -0.35);
        hero.group.scale.setScalar(0.42);
        hero.group.position.set(player.pos.x, 0.85 + player.pos.y + Math.sin(elapsed * 4.5) * 0.02, player.pos.z + 0.38 + ev.stroke * 0.1);
        hero.group.rotation.y = 0;
        hero.group.rotation.z = -ev.stroke * 0.10 + Math.sin(elapsed * 1.9) * 0.02;
        hero.update(dt, { speed: 0, grounded: true, vy: 0, frontView: false, viewSector: 'back', moveRight: 0 }, camera);
      }
    } else {
      // Moored at the shore: the player steps onto the wooden dock.
      hero.setVisible(true);
      hero.group.scale.setScalar(1);
      hero.group.position.set(0, 0.2, -716);
      hero.group.rotation.y = 0;
      hero.group.rotation.z = 0;
      hero.update(dt, { speed: 0, grounded: true, vy: 0, frontView: true, viewSector: 'front', moveRight: 0 }, camera);
      triggerWin();
    }
    updateHud();
  }

  function simulate(dt) {
    if (chapter === 'nile') { simulateNile(dt); return; }
    invulnerable = Math.max(0, invulnerable - dt);
    streakTimer -= dt;
    if (streakTimer <= 0) streak = 0;
    jumpBuffer = Math.max(0, jumpBuffer - dt);
    coyote = Math.max(0, coyote - dt);

    const input = readInput();
    const cy = cam.yaw;
    const fx = -Math.sin(cy);
    const fz = -Math.cos(cy);
    const rx = Math.cos(cy);
    const rz = -Math.sin(cy);
    const wishX = rx * input.x + fx * input.y;
    const wishZ = rz * input.x + fz * input.y;

    // ——— Horizontal acceleration ———
    const grounded = player.grounded;
    if (input.mag > 0.06) {
      const accel = grounded ? GROUND_ACCEL : AIR_ACCEL;
      player.vel.x = moveToward(player.vel.x, wishX * RUN_SPEED, accel * dt);
      player.vel.z = moveToward(player.vel.z, wishZ * RUN_SPEED, accel * dt);
      player.headingTarget = Math.atan2(-wishX, -wishZ);
    } else if (grounded) {
      player.vel.x = moveToward(player.vel.x, 0, FRICTION * dt);
      player.vel.z = moveToward(player.vel.z, 0, FRICTION * dt);
    }
    const hSpeed = Math.hypot(player.vel.x, player.vel.z);
    player.speed = hSpeed;

    // ——— Jump ———
    const jumpHeld = pressed.has('Space') || touchJumpHeld;
    if (jumpBuffer > 0 && (player.grounded || coyote > 0)) {
      startJump();
    }

    // --- Grounded movement ---
    if (player.grounded) {
      const nx = player.pos.x + player.vel.x * dt;
      const nz = player.pos.z + player.vel.z * dt;
      if (chapter === 'muizz' && muizzLevel) {
        // Free movement across the whole walkable street and side lanes.
        const feetY = player.pos.y;
        const fromX = player.pos.x;
        const fromZ = player.pos.z;
        let tx = nx;
        let tz = nz;
        if (muizzLevel.collide(tx, tz, 0.34, feetY, fromX, fromZ)) {
          const canX = !muizzLevel.collide(nx, fromZ, 0.34, feetY, fromX, fromZ);
          const canZ = !muizzLevel.collide(fromX, nz, 0.34, feetY, fromX, fromZ);
          if (canX) { tx = nx; tz = fromZ; player.vel.z *= 0.25; }
          else if (canZ) { tx = fromX; tz = nz; player.vel.x *= 0.25; }
          else { tx = fromX; tz = fromZ; player.vel.x *= 0.2; player.vel.z *= 0.2; }
        }
        const support = muizzLevel.groundAt(tx, tz);
        if (support < feetY - 0.28) {
          // Stepped off a crate/cart top: start falling instead of snapping down.
          player.pos.x = tx;
          player.pos.z = tz;
          player.grounded = false;
          player.vel.y = 0;
          player.island = null;
          coyote = 0.1;
        } else {
          player.pos.x = tx;
          player.pos.z = tz;
          player.pos.y = support;
        }
      } else {
        const ground = (chapter === 'cairo') ? gizaGroundAt(nx, nz, EDGE_MARGIN)
          : (chapter === 'aswan') ? aswanGroundAt(nx, nz, EDGE_MARGIN)
          : sampleGround(world.islands, nx, nz, EDGE_MARGIN);
        if (ground) {
          const stepUp = ground.y - player.pos.y;
          if (stepUp > 0.68) {
            // A cliff wall: stop instead of teleporting up it.
            player.vel.x *= 0.3;
            player.vel.z *= 0.3;
          } else {
            player.pos.x = nx;
            player.pos.z = nz;
            player.pos.y = ground.y;
            player.island = ground.island;
          }
        } else {
          // Walked past the edge - fall, but keep a short coyote window.
          player.pos.x = nx;
          player.pos.z = nz;
          player.grounded = false;
          player.island = null;
          coyote = 0.13;
        }
      }
    }

    // ——— Airborne movement ———
    if (!player.grounded) {
      let gravityMul = 1;
      if (!jumpHeld && player.vel.y > 5.0) gravityMul = 1.75;
      player.vel.y -= GRAVITY * gravityMul * dt;
      if (player.vel.y < -32) player.vel.y = -32;

      const prevY = player.pos.y;
      let airX = player.pos.x + player.vel.x * dt;
      let airZ = player.pos.z + player.vel.z * dt;
      if (chapter === 'muizz' && muizzLevel) {
        const feetY = player.pos.y;
        const fromX = player.pos.x;
        const fromZ = player.pos.z;
        if (muizzLevel.collide(airX, airZ, 0.34, feetY, fromX, fromZ)) {
          if (!muizzLevel.collide(airX, fromZ, 0.34, feetY, fromX, fromZ)) { airZ = fromZ; player.vel.z *= 0.3; }
          else if (!muizzLevel.collide(fromX, airZ, 0.34, feetY, fromX, fromZ)) { airX = fromX; player.vel.x *= 0.3; }
          else { airX = fromX; airZ = fromZ; player.vel.x *= 0.2; player.vel.z *= 0.2; }
        }
      }
      player.pos.x = airX;
      player.pos.z = airZ;
      player.pos.y += player.vel.y * dt;

      if (player.vel.y <= 0 && player.pos.y < 6) {
        const muizzSupport = (chapter === 'muizz' && muizzLevel) ? muizzLevel.groundAt(player.pos.x, player.pos.z) : 0;
        const ground = (chapter === 'muizz' && muizzLevel)
          ? { ok: true, y: muizzSupport, surfaceY: muizzSupport, island: null }
          : (chapter === 'cairo') ? gizaGroundAt(player.pos.x, player.pos.z, EDGE_MARGIN) : (chapter === 'aswan') ? aswanGroundAt(player.pos.x, player.pos.z, EDGE_MARGIN) : sampleGround(world.islands, player.pos.x, player.pos.z, EDGE_MARGIN);
        const landSnap = chapter === 'muizz' ? 0.22 : 0.06;
        if (ground && prevY >= ground.y - landSnap && player.pos.y <= ground.y) {
          const impact = -player.vel.y;
          player.pos.y = ground.y;
          player.vel.y = 0;
          player.grounded = true;
          player.island = ground.island;
          player.landImpact = impact;
          // Landed: keep jump mode; hero.update() shows recovery poses 6-7.
          landRecover = 0.22;
          if (impact > 6.5) {
            world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.06, player.pos.z), '#fff3e0', '#dbe9ff', 8, 1.4);
            if (impact > 14) shake = Math.max(shake, 0.1);
          }
          jumpBuffer = 0;
          coyote = 0;
        }
      }
    }

    // --- Rotation ---
    const turnRate = player.grounded ? 14 : 8;
    player.heading = dampAngle(player.heading, player.headingTarget, turnRate, dt);
    hero.group.rotation.y = player.heading;
    hero.group.position.copy(player.pos);

    // --- Al-Muizz shortcut portals ---
    if (chapter === 'muizz' && muizzLevel) {
      const sc = muizzLevel.checkShortcut(player.pos.x, player.pos.z);
      if (sc) {
        player.pos.set(sc.x, muizzLevel.groundAt(sc.x, sc.z), sc.z);
        player.vel.set(0, 0, 0);
        player.grounded = true;
        player.heading = 0;
        player.headingTarget = 0;
        player.island = null;
        jumpBuffer = 0;
        coyote = 0;
        cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
        cam.yaw = 0;
        cam.targetYaw = 0;
        cam.lastLookTime = elapsed;
        muizzShortcutsUsed++;
        hero.group.position.copy(player.pos);
        hero.group.rotation.y = 0;
        maxDistance = Math.max(maxDistance, clamp(-player.pos.z, 0, chapterLength()));
        flashScreen('radial-gradient(circle at 50% 55%, rgba(140,240,255,0.7), rgba(20,90,150,0.22))', 0.55, 480);
        showToast(`Shortcut! ${sc.skipMeters} m ahead`, 'gold', 2000);
      }
    }

    // --- Checkpoint ---
    if (player.grounded && player.island && player.island.index > checkpoint.islandIndex) {
      if (chapter === 'aswan' || chapter === 'cairo') {
        // Flat rectangular platforms: islandSurfaceY() is for Skyway's round islands
        // and would produce NaN for Giza/Aswan, freezing the game on respawn.
        const isl = player.island;
        checkpoint.islandIndex = isl.index;
        checkpoint.x = isl.cx;
        checkpoint.z = isl.cz;
        checkpoint.y = Number.isFinite(isl.surfaceY) ? isl.surfaceY : player.pos.y;
      } else {
        const isl = player.island;
        const cpRho = 0.64;
        const sz = isl.cz + isl.radius * cpRho * 0.96;
        checkpoint.islandIndex = isl.index;
        checkpoint.x = isl.cx;
        checkpoint.z = sz;
        checkpoint.y = islandSurfaceY(isl, 0, sz - isl.cz);
      }
    }

    // --- Collectibles ---
    const pcx = player.pos.x;
    const pcy = player.pos.y + 0.95;
    const pcz = player.pos.z;
    if (chapter === 'aswan') {
      collectAswanMotesNear(pcx, pcy, pcz);
    } else if (chapter === 'cairo') {
      collectGizaMotesNear(pcx, pcy, pcz);
      for (const g of aswanMoteMeshes) {
        if (!g.visible) continue;
        g.position.y = g.userData.baseY + Math.sin(elapsed * 2.2 + g.userData.id * 0.35) * 0.08;
        g.rotation.y += dt * 0.8;
      }
    } else if (chapter === 'muizz') {
      collectMuizzMotesNear(pcx, pcy, pcz);
      animateMuizzMotes(elapsed);
    } else {
      const collectR2 = COLLECT_RADIUS * COLLECT_RADIUS;
      for (let i = 0; i < world.motes.length; i++) {
        const m = world.motes[i];
        if (m.collected) continue;
        if (Math.abs(m.z - pcz) > 2.4) continue;
        const dx = m.x - pcx;
        const dy = m.baseY - pcy;
        const dz = m.z - pcz;
        if (dx * dx + dy * dy + dz * dz <= collectR2) {
          if (world.collectMote(i)) {
            if (streakTimer <= 0) streak = 0;
            streak += 1;
            streakTimer = 2.8;
            motesCollected += 1;
            audio.collect(streak - 1);
            popMoteCard();
            updateHud();
            if (motesCollected === world.totalMotes) {
              showToast('Every sun mote gathered - the sky is yours', 'gold', 3000);
            }
          }
        }
      }
    }

    // --- Hazards (chapter-specific) ---
    if (invulnerable <= 0) {
      if (chapter === 'skyway') {
        const center = new THREE.Vector3(pcx, pcy, pcz);
        for (let i = 0; i < world.hazards.length; i++) {
          const h = world.hazards[i];
          if (Math.abs(h.current.z - pcz) > 3) continue;
          const dx = h.current.x - pcx;
          const dy = h.current.y - pcy;
          const dz = h.current.z - pcz;
          if (dx * dx + dy * dy + dz * dz <= WISP_RADIUS * WISP_RADIUS) {
            let nx = pcx - h.current.x;
            let nz = pcz - h.current.z;
            const len = Math.hypot(nx, nz) || 1;
            nx /= len; nz /= len;
            player.vel.x = nx * 7.4 + player.vel.x * 0.15;
            player.vel.z = nz * 7.4 + player.vel.z * 0.15;
            player.vel.y = 6.6;
            player.grounded = false;
            player.island = null;
            coyote = 0;
            jumpBuffer = 0;
            invulnerable = hitInvulnForDifficulty();
            shake = 0.36;
            streak = 0;
            streakTimer = 0;
            player.hp = Math.max(0, player.hp - 1);
            updateHearts();
            world.burst(center, '#b487ff', '#ff8ee1', 22, 4.4);
            flashScreen('radial-gradient(circle at 50% 55%, rgba(233,176,255,0.65), rgba(120,73,206,0.25))', 0.58, 460);
            if (selectedHero === 'girl') audio.playSfx(SOFI_HIT_SRC, { volume: 0.85 }); else audio.hit();
            hero.play('collision', { force: true, onEnd: () => { if (state === 'playing') hero.play('idle', { force: true }); } });
            if (player.hp <= 0) { triggerGameOver('A storm wisp knocked you out! 3 hits = Game Over.'); return; }
            showToast(`Hit! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1800);
            break;
          }
        }
      } else if (chapter === 'cairo' && gizaLevel && Array.isArray(gizaLevel.hazards)) {
        const center = new THREE.Vector3(pcx, pcy, pcz);
        for (let i = 0; i < gizaLevel.hazards.length; i++) {
          const h = gizaLevel.hazards[i];
          if (Math.abs(h.current.z - pcz) > 3) continue;
          const dx = h.current.x - pcx;
          const dy = h.current.y - pcy;
          const dz = h.current.z - pcz;
          if (dx * dx + dy * dy + dz * dz <= 1.35 * 1.35) {
            let nx = pcx - h.current.x;
            let nz = pcz - h.current.z;
            const len = Math.hypot(nx, nz) || 1;
            nx /= len; nz /= len;
            player.vel.x = nx * 7.4 + player.vel.x * 0.15;
            player.vel.z = nz * 7.4 + player.vel.z * 0.15;
            player.vel.y = 6.6;
            player.grounded = false;
            player.island = null;
            coyote = 0;
            jumpBuffer = 0;
            invulnerable = hitInvulnForDifficulty();
            shake = 0.36;
            streak = 0;
            streakTimer = 0;
            player.hp = Math.max(0, player.hp - 1);
            updateHearts();
            world.burst(center, '#ffcf7a', '#d7a44a', 18, 3.8);
            flashScreen('radial-gradient(circle at 50% 55%, rgba(255,214,130,0.55), rgba(130,90,30,0.2))', 0.52, 420);
            if (selectedHero === 'girl') audio.playSfx(SOFI_HIT_SRC, { volume: 0.85 }); else audio.hit();
            hero.play('collision', { force: true, onEnd: () => { if (state === 'playing') hero.play('idle', { force: true }); } });
            if (player.hp <= 0) { triggerGameOver('The pharaoh guardians defeated you! 3 hits = Game Over.'); return; }
            showToast(`Hit! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1800);
            break;
          }
        }

        // Boss beams
        if (gizaLevel.beams && gizaLevel.beams.length) {
          const center = new THREE.Vector3(pcx, pcy, pcz);
          for (let i = gizaLevel.beams.length - 1; i >= 0; i--) {
            const b = gizaLevel.beams[i];
            const dx = b.mesh.position.x - pcx;
            const dy = b.mesh.position.y - pcy;
            const dz = b.mesh.position.z - pcz;
            if (dx*dx + dy*dy + dz*dz <= 1.0) {
              // remove beam
              b.life = 0; b.mesh.position.y = -999;
              let nx = pcx - b.mesh.position.x; let nz = pcz - b.mesh.position.z; const len = Math.hypot(nx,nz)||1; nx/=len; nz/=len;
              player.vel.x = nx * 6.5 + player.vel.x * 0.15; player.vel.z = nz * 6.5 + player.vel.z * 0.15; player.vel.y = 5.5;
              player.grounded = false; player.island = null; coyote = 0; jumpBuffer = 0; invulnerable = Math.max(1.2, hitInvulnForDifficulty() - 0.2); shake = 0.3; streak = 0; streakTimer = 0;
              player.hp = Math.max(0, player.hp - 1); updateHearts();
              world.burst(center, '#ffe27a', '#ffbf4a', 16, 3.2);
              flashScreen('radial-gradient(circle at 50% 55%, rgba(255,225,120,0.55), rgba(140,90,20,0.2))', 0.45, 360);
              if (selectedHero === 'girl') audio.playSfx(SOFI_HIT_SRC, { volume: 0.85 }); else audio.hit();
              hero.play('collision', { force: true, onEnd: () => { if (state === 'playing') hero.play('idle', { force: true }); } });
              if (player.hp <= 0) { triggerGameOver('The priest\'s beam defeated you! 3 hits = Game Over.'); return; }
              showToast(`Beam hit! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1600);
              break;
            }
          }
        }
      } else if (chapter === 'aswan' && aswanLevel && Array.isArray(aswanLevel.crocodiles)) {
        const center = new THREE.Vector3(pcx, pcy, pcz);
        for (let i = 0; i < aswanLevel.crocodiles.length; i++) {
          const c = aswanLevel.crocodiles[i];
          if (!c || !c.group || !c.group.visible) continue;
          if (c.hitCooldown > 0) continue;
          if (Math.abs(c.current.z - pcz) > 3.5) continue;
          const dx = c.current.x - pcx;
          const dy = c.current.y - pcy;
          const dz = c.current.z - pcz;
          const reach = c.attackActive ? 2.05 : 1.25;
          if (dx * dx + dy * dy + dz * dz <= reach * reach) {
            // only hurt player on attack contact
            if (!c.attackActive) continue;
            let nx = pcx - c.current.x;
            let nz = pcz - c.current.z;
            const len = Math.hypot(nx, nz) || 1;
            nx /= len; nz /= len;
            player.vel.x = nx * 6.8 + player.vel.x * 0.15;
            player.vel.z = nz * 6.8 + player.vel.z * 0.15;
            player.vel.y = 5.8;
            player.grounded = false;
            player.island = null;
            coyote = 0;
            jumpBuffer = 0;
            invulnerable = hitInvulnForDifficulty();
            shake = 0.34;
            streak = 0;
            streakTimer = 0;
            player.hp = Math.max(0, player.hp - 1);
            updateHearts();
            world.burst(center, '#7ad3a8', '#d7c27a', 16, 3.4);
            flashScreen('radial-gradient(circle at 50% 55%, rgba(255,225,150,0.45), rgba(60,120,70,0.18))', 0.45, 360);
            if (selectedHero === 'girl') audio.playSfx(SOFI_HIT_SRC, { volume: 0.85 }); else audio.hit();
            hero.play('collision', { force: true, onEnd: () => { if (state === 'playing') hero.play('idle', { force: true }); } });
            if (typeof aswanLevel.markCrocHitPlayer === 'function') aswanLevel.markCrocHitPlayer(c);
            if (player.hp <= 0) { triggerGameOver("A crocodile guard got you! 3 hits = Game Over."); return; }
            showToast(`Hit! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1800);
            break;
          }
        }
      }
    }

    // --- Final Aswan boss: fire-breathing crocodile at 680 m ---
    if (chapter === 'aswan' && aswanLevel && aswanLevel.boss) {
      const boss = aswanLevel.boss;
      if (!boss.defeated && boss.active) {
        // Same crocodile SFX used by the Aswan guards, only once the boss is near.
        if (!boss._sfxActivated) {
          boss._sfxActivated = true;
          audio.playSfx(CROC_SOUND_SRC, { volume: 0.36 });
        }
        if (boss.warningCount !== boss._sfxWarnCount) {
          boss._sfxWarnCount = boss.warningCount;
          audio.playSfx(CROC_SOUND_SRC, { volume: 0.45 });
        }
        // Block the road until the boss is beaten.
        if (player.pos.z < boss.blockLineZ) {
          player.pos.z = boss.blockLineZ;
          if (player.vel.z < 0) player.vel.z = 0;
        }
        // Leap-stomp the boss to knock health off (game has run + jump only).
        if (!player.grounded && player.vel.y < 0 && boss.hitCooldown <= 0 &&
            player.pos.y > 1.15 &&
            Math.hypot(player.pos.x - boss.current.x, player.pos.z - boss.current.z) < 2.35) {
          if (boss.hit(20)) {
            player.vel.y = 8.4;
            player.grounded = false;
            boss.hitCooldown = 0.55;
            shake = 0.22;
            audio.hit();
            world.burst(new THREE.Vector3(player.pos.x, player.pos.y + 0.4, player.pos.z), '#ffb45a', '#7ad3a8', 14, 3.0);
            if (boss.defeated) {
              showToast('The fire crocodile collapses - the path to Abu Simbel is open!', 'gold', 3000);
              audio.win();
            } else {
              showToast(`Crocodile boss hit! ${boss.hp} / ${boss.maxHp} HP`, 'gold', 1200);
            }
          }
        }
        // Fire breath from the mouth can actually hit the player (short range).
        if (invulnerable <= 0 && boss.fireActive && !boss.fireDidHit) {
          const fx = boss.flameOrigin.x - pcx;
          const fy = boss.flameOrigin.y - pcy;
          const fz = boss.flameOrigin.z - pcz;
          if (fx * fx + fy * fy + fz * fz <= 2.5 * 2.5) {
            boss.markFireHitPlayer();
            if (hurtByBoss(boss.flameOrigin.x, boss.flameOrigin.z, true)) {
              triggerGameOver('The fire crocodile breathed fire and knocked you out!'); return;
            }
            showToast(`Fire breath! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1800);
          }
        }
        // Bite contact hurts the player.
        if (invulnerable <= 0 && boss.attackActive && boss.hitCooldown <= 0) {
          const bx = boss.current.x - pcx;
          const by = boss.current.y - pcy;
          const bz = boss.current.z - pcz;
          if (bx * bx + by * by + bz * bz <= 2.3 * 2.3) {
            boss.markHitPlayer();
            boss.hitCooldown = 1.2;
            if (hurtByBoss(boss.current.x, boss.current.z, false)) {
              triggerGameOver('The fire crocodile defeated you!'); return;
            }
            showToast(`Hit! ${player.hp} heart${player.hp === 1 ? '' : 's'} left`, 'bad', 1800);
          }
        }
      }
      if (!hasShownBossHint && boss.active && !boss.defeated && -player.pos.z > 620) {
        hasShownBossHint = true;
        showToast('Fire crocodile ahead! Leap onto it or dodge its fire and bites.', 'warn', 3200);
      }
    }

    // --- Crocodile proximity sound (Aswan) ---
    if (state === 'playing' && chapter === 'aswan' && aswanLevel && Array.isArray(aswanLevel.crocodiles)) {
      for (let i = 0; i < aswanLevel.crocodiles.length; i++) {
        const c = aswanLevel.crocodiles[i];
        if (!c || !c.group) continue;
        const dx = c.current.x - player.pos.x;
        const dz = c.current.z - player.pos.z;
        const dist = Math.hypot(dx, dz);
        c._soundCooldown = Math.max(0, (c._soundCooldown || 0) - dt);
        const near = dist < 9.5;
        const veryNear = dist < 5.5;

        if (near && !c._soundPlayed && c._soundCooldown <= 0 && c.group.visible) {
          c._sound = audio.playTrackedSfx ? audio.playTrackedSfx(CROC_SOUND_SRC, { volume: veryNear ? 0.42 : 0.26 }) : null;
          if (!c._sound) { audio.playSfx(CROC_SOUND_SRC, { volume: veryNear ? 0.42 : 0.26 }); }
          c._soundPlayed = true;
          c._soundCooldown = 7 + Math.random() * 4; // don't repeat too often
        }

        if (c._sound) {
          // fade volume by distance while playing
          const vol = dist < 4 ? 0.48 : dist < 7 ? 0.32 : dist < 10 ? 0.16 : 0.04;
          try { c._sound.volume = Math.max(0, Math.min(0.5, vol)); } catch {}
          if (dist > 12 || c._sound.ended) {
            try { if (dist > 12) { c._sound.volume = 0.02; } } catch {}
          }
          if (c._sound.ended || dist > 14) {
            try { c._sound.pause(); } catch {}
            c._sound = null;
          }
        }

        // allow a new sound only after player has moved away/passed and cooldown elapsed
        if (!near && dist > 12) {
          c._soundPlayed = false;
        }
      }
    }

    // --- Giza mummy proximity sound (regular monsters, not final boss) ---
    if (state === 'playing' && chapter === 'cairo' && gizaLevel && Array.isArray(gizaLevel.hazards)) {
      for (let i = 0; i < gizaLevel.hazards.length; i++) {
        const h = gizaLevel.hazards[i];
        if (!h || !h.mesh) continue;
        const dx = h.current.x - player.pos.x;
        const dz = h.current.z - player.pos.z;
        const dist = Math.hypot(dx, dz);
        h._soundCooldown = Math.max(0, (h._soundCooldown || 0) - dt);
        const near = dist < 10;
        const veryNear = dist < 5.5;
        if (near && !h._soundPlayed && h._soundCooldown <= 0) {
          h._sound = audio.playTrackedSfx ? audio.playTrackedSfx(GIZA_MONSTER_SRC, { volume: veryNear ? 0.4 : 0.24 }) : null;
          if (!h._sound) { audio.playSfx(GIZA_MONSTER_SRC, { volume: veryNear ? 0.4 : 0.24 }); }
          h._soundPlayed = true;
          h._soundCooldown = 8 + Math.random() * 5;
        }
        if (h._sound) {
          const vol = dist < 4 ? 0.46 : dist < 7 ? 0.3 : dist < 10 ? 0.14 : 0.04;
          try { h._sound.volume = Math.max(0, Math.min(0.5, vol)); } catch {}
          if (h._sound.ended || dist > 14) {
            try { if (!h._sound.ended) h._sound.pause(); } catch {}
            h._sound = null;
          }
        }
        if (!near && dist > 12) h._soundPlayed = false;
      }
    }

    // --- Fall recovery ---
    if (player.pos.y < checkpoint.y - 13 || player.pos.y < -18) {
      doRespawn();
    }

    // --- Progress ---
    const dist = clamp(-player.pos.z, 0, chapterLength());
    if (dist > maxDistance) maxDistance = dist;

    if (!midLaughPlayed && maxDistance >= chapterLength() * 0.5) {
      midLaughPlayed = true;
      if (selectedHero === 'bobo') {
        audio.playSfx(BOBO_LAUGH_SRC, { volume: 0.55 });
        showToast(chapter === 'cairo' ? 'Bobo laughs at the pyramids! Keep going!' : chapter === 'aswan' ? 'Bobo laughs by the Nile! Keep going!' : 'Bobo laughs it off! Keep going!', 'gold', 1600);
      }
    }

    if (!sofiLaugh400Played && selectedHero === 'girl' && maxDistance >= 400) {
      sofiLaugh400Played = true;
      audio.playSfx(SOFI_LAUGH_SRC, { volume: 0.72 });
    }

    if (!hasShownOpeningToast && runTime > 0.75) {
      hasShownOpeningToast = true;
      showToast(
        chapter === 'muizz' ? 'Collect gold coins, try the side lanes, and reach Al-Hakim Mosque'
          : chapter === 'cairo' ? 'Follow the sun motes across the Giza desert to the pyramids'
          : chapter === 'aswan' ? 'Follow the sun motes along the Nile to Abu Simbel'
          : 'Follow the sun motes to the golden gate',
        'gold', 2600,
      );
    }
    if (chapter === 'skyway' && !hasSeenWispMessage && player.pos.z < world.islands[7].cz + 7.5) {
      hasSeenWispMessage = true;
      showToast('Storm wisps ahead - weave around them', '', 2500);
    }
    if (chapter === 'cairo' && !hasSeenWispMessage && maxDistance > 80) {
      hasSeenWispMessage = true;
      showToast('Pharaoh guardians ahead - dodge them!', '', 2200);
    }
    if (chapter === 'skyway' && !gateWarned && player.pos.z < GATE_Z + 62) {
      gateWarned = true;
      showToast('The golden gate is close', 'gold', 2500);
    }
    if (chapter === 'cairo' && !gateWarned && dist > Giza.length - 80) {
      gateWarned = true;
      showToast('The pyramids are close', 'gold', 2500);
    }
    if (chapter === 'aswan' && !gateWarned && dist > Aswan.length - 80) {
      gateWarned = true;
      showToast('Abu Simbel is close', 'gold', 2500);
    }

    // --- Finish ---
    if (chapter === 'cairo') {
      if (gizaRun && player.grounded && gizaRun.finished(player.pos.x, -player.pos.z)) {
        triggerWin();
      }
    } else if (chapter === 'aswan') {
      const bossCleared = !aswanLevel || !aswanLevel.boss || aswanLevel.boss.defeated;
      if (bossCleared && aswanRun && player.grounded && aswanRun.finished(player.pos.x, -player.pos.z)) {
        triggerWin();
      }
    } else if (chapter === 'muizz') {
      if (muizzRun && player.grounded && muizzRun.finished(player.pos.x, -player.pos.z)) {
        triggerWin();
      }
    } else {
      if (player.pos.z <= GATE_Z) triggerWin();
    }
  }

  // ————————————————————————————— Cameras —————————————————————————————
  const _camLook = new THREE.Vector3();
  const _camDesired = new THREE.Vector3();

  function computeFollowCamera(dt, titleMode, celebrateMode) {
    const portrait = camera.aspect < 0.85;
    const aspect = camera.aspect;

    if (titleMode) {
      if (chapter === 'muizz') {
        // Keep the hero locked to the static backdrop's camera pose (no sway).
        cam.targetYaw = 0.18;
        cam.targetPitch = 0.2;
      } else {
        cam.targetYaw = 0.36 + Math.sin(elapsed * 0.13) * 0.24;
        cam.targetPitch = 0.21 + Math.sin(elapsed * 0.1) * 0.028;
      }
    } else if (celebrateMode) {
      if (chapter === 'muizz') {
        cam.targetYaw = dampAngle(cam.targetYaw, 0, 2.5, dt);
        cam.targetPitch = 0.23;
      } else {
        cam.targetYaw += dt * 0.16;
        cam.targetPitch = 0.23;
      }
    }

    cam.yaw = dampAngle(cam.yaw, cam.targetYaw, titleMode ? 1.6 : 11, dt);
    cam.pitch = damp(cam.pitch, cam.targetPitch, titleMode ? 1.4 : 11, dt);
    const baseDist = titleMode ? (portrait ? 10.2 : 8.5) : celebrateMode ? 9.0 : chapter === 'nile' ? (portrait ? 10.4 : 9.4) : portrait ? 9.4 : 7.9;
    const dist = clamp(baseDist + (titleMode ? 0 : cam.zoom), 4.5, 16);
    cam.dist = damp(cam.dist, dist, 2.5, dt);

    const focusTargetY = player.pos.y + (chapter === 'nile' ? 0.95 : 1.25);
    cam.focus.x = damp(cam.focus.x, player.pos.x, titleMode ? 3 : 12, dt);
    cam.focus.y = damp(cam.focus.y, focusTargetY, titleMode ? 3 : 12, dt);
    cam.focus.z = damp(cam.focus.z, player.pos.z, titleMode ? 3 : 14, dt);

    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    _camDesired.set(
      cam.focus.x + Math.sin(cam.yaw) * cp * cam.dist,
      cam.focus.y + sp * cam.dist,
      cam.focus.z + Math.cos(cam.yaw) * cp * cam.dist,
    );

    if (chapter === 'muizz' && muizzLevel) {
      // Keep the camera inside the walkable street/alley corridor and above the floor.
      muizzLevel.clampCamera(cam.focus, _camDesired);
    } else if (chapter !== 'nile') {
      // Keep the lens just above the terrain even at low pitch (Nile has open water).
      const below = sampleGround(world.islands, _camDesired.x, _camDesired.z, -0.9);
      if (below && _camDesired.y < below.y + 0.75) _camDesired.y = below.y + 0.75;
    }

    camera.position.copy(_camDesired);

    const fx = -Math.sin(cam.yaw);
    const fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw);
    const rz = -Math.sin(cam.yaw);

    if (titleMode) {
      if (portrait) {
        _camLook.set(
          cam.focus.x + fx * 0.8 - rx * 0.18,
          cam.focus.y - 0.6,
          cam.focus.z + fz * 0.8 - rz * 0.18,
        );
      } else {
        const side = aspect > 1.5 ? 1.72 : 1.1;
        _camLook.set(
          cam.focus.x + fx * 1.25 - rx * side,
          cam.focus.y + 0.52,
          cam.focus.z + fz * 1.25 - rz * side,
        );
      }
    } else if (celebrateMode) {
      _camLook.set(cam.focus.x + fx * 0.2, cam.focus.y + 0.55, cam.focus.z + fz * 0.2);
    } else {
      const up = portrait ? 1.05 : 0.7;
      _camLook.set(cam.focus.x + fx * 0.45, cam.focus.y + up, cam.focus.z + fz * 0.45);
    }

    if (shake > 0.0005 && !titleMode && !celebrateMode) {
      const s = shake;
      camera.position.x += (Math.random() - 0.5) * s * 1.7;
      camera.position.y += (Math.random() - 0.5) * s * 1.3;
      camera.position.z += (Math.random() - 0.5) * s * 1.7;
      _camLook.x += (Math.random() - 0.5) * s * 0.9;
      _camLook.y += (Math.random() - 0.5) * s * 0.9;
    }
    shake = Math.max(0, shake - dt * 1.7);

    camera.lookAt(_camLook);
  }

  // ————————————————————————————— Main step —————————————————————————————
  let governorTime = 0;
  let governorFrames = 0;

  function step(dt, rawDt) {
    elapsed += dt;

    if (state === 'playing') {
      runTime += dt;
      simulate(dt);
      computeFollowCamera(dt, false, false);
      // Nile manages the seated passenger inside the boat (no running on the river).
      if (chapter !== 'nile') {
        // Gameplay auto-follow: when the player is moving and hasn't touched the look controls,
        // gently swing the camera behind their direction of travel (but not when backing toward camera).
        const camFx = -Math.sin(cam.yaw);
        const camFz = -Math.cos(cam.yaw);
        const moveForwardDot = (player.vel.x * camFx + player.vel.z * camFz);
        const movingBackward = moveForwardDot < -0.15 && player.speed > 0.35;
        if (chapter === 'muizz') {
          // Al-Muizz: keep the camera looking down the street, or down the side alley you entered.
          if (elapsed - cam.lastLookTime > 1.25) {
            const corridor = Muizz.corridorYaw(player.pos.x, player.pos.z);
            cam.targetYaw = dampAngle(cam.targetYaw, corridor, 3.4, dt);
          }
        } else if (elapsed - cam.lastLookTime > 1.15 && player.speed > 1.2) {
          // If moving mostly backward toward camera, keep camera in front so face is visible.
          if (!movingBackward) {
            cam.targetYaw = dampAngle(cam.targetYaw, player.heading, 1.5, dt);
          }
        }
        cam.targetYaw = clamp(cam.targetYaw, -Math.PI * 2.5, Math.PI * 2.5);
        hero.group.position.copy(player.pos);
        hero.group.rotation.y = chapter === 'muizz' ? player.heading : 0;
        hero.group.rotation.z = 0;

        // Drive sprite animation (collision/win/loss are locked inside hero).
        if (!hero.isLocked()) {
          if (!player.grounded) {
            if (hero.mode !== 'jump') hero.play('jump', { force: true, restart: true });
          } else if (landRecover > 0) {
            landRecover = Math.max(0, landRecover - dt);
            if (hero.mode !== 'jump') hero.play('jump', { force: true });
          } else if (player.speed > 0.45) {
            if (hero.mode !== 'run') hero.play('run', { force: true });
          } else {
            if (hero.mode !== 'idle') hero.play('idle', { force: true });
          }
        }

        const yawDiff = Math.atan2(Math.sin(cam.yaw - player.heading), Math.cos(cam.yaw - player.heading));
        const ad = Math.abs(yawDiff);
        let viewSector = 'back';
        if (ad < Math.PI * 0.35) viewSector = 'back';
        else if (ad > Math.PI * 0.50) viewSector = 'front';
        else viewSector = (yawDiff > 0 ? 'right' : 'left');

        // Movement relative to camera (used for facing/flip decisions).
        const camRightX = Math.cos(cam.yaw);
        const camRightZ = -Math.sin(cam.yaw);
        const moveRight = player.vel.x * camRightX + player.vel.z * camRightZ;
        // moveForward positive = moving away from camera (same as cam forward).
        const moveForward = moveForwardDot;

        // When moving backward toward camera, show the face/front views.
        if (movingBackward) {
          if (Math.abs(moveRight) > 0.55) viewSector = moveRight > 0 ? 'right' : 'left';
          else viewSector = 'front';
        } else if (player.speed > 0.35 && moveForwardDot > 0.15) {
          // Moving forward: keep back-oriented views.
          if (viewSector === 'front') viewSector = 'back';
        }
        const frontView = viewSector === 'front';
        const isRunningNow = player.grounded && player.speed > 0.45 && !hero.isLocked();
        if (isRunningNow) audio.startRunLoop(); else audio.stopRunLoop();

        hero.setVisible(invulnerable <= 0 || invulnerable > 1.2 || Math.sin(elapsed * 34) > -0.35);
        hero.update(dt, {
          speed: player.speed,
          grounded: player.grounded,
          vy: player.vel.y,
          frontView,
          viewSector,
          moveRight,
          useHeading: chapter === 'muizz',
        }, camera);
      }
      if (chapter === 'cairo') { if (gizaLevel) gizaLevel.update(Math.max(0, -player.pos.z), elapsed, dt, {x:player.pos.x,y:player.pos.y,z:player.pos.z}); }
      else if (chapter === 'aswan') { if (aswanLevel) aswanLevel.update(Math.max(0, -player.pos.z), elapsed, dt, {x:player.pos.x,y:player.pos.y,z:player.pos.z}); }
      else if (chapter === 'nile') { if (nileLevel) nileLevel.updateVisuals(elapsed); }
      else if (chapter === 'muizz') {
        if (muizzLevel) muizzLevel.update(elapsed, dt, { x: player.pos.x, y: player.pos.y, z: player.pos.z });
        animateMuizzMotes(elapsed);
      }
      else { world.update(dt, elapsed, player.pos); }
      if (chapter !== 'nile') updateRashida(dt);
      updateHud();
    } else if (state === 'title') {
      hero.group.position.copy(player.pos);
      hero.group.rotation.y = 0;
      hero.group.rotation.z = 0;
      hero.setVisible(true);
      if (!hero.isLocked() && hero.mode !== 'idle') hero.play('idle', { force: true });
      if (!hero.isLocked() && hero.mode === 'idle') { /* keep */ }
      // Ensure idle pose on title.
      if (hero.mode !== 'idle' && !hero.isLocked()) hero.play('idle', { force: true });
      const titleYawDiff = Math.atan2(Math.sin(cam.yaw - player.heading), Math.cos(cam.yaw - player.heading));
      hero.update(dt, { speed: 0, grounded: true, vy: 0, frontView: Math.abs(titleYawDiff) > Math.PI * 0.55, useHeading: chapter === 'muizz' }, camera);
      computeFollowCamera(dt, true, false);
      if (chapter === 'cairo') { if (gizaLevel) gizaLevel.update(0, elapsed, 0, {x:player.pos.x,y:player.pos.y,z:player.pos.z}); }
      else if (chapter === 'aswan') { if (aswanLevel) aswanLevel.update(0, elapsed, 0, {x:player.pos.x,y:player.pos.y,z:player.pos.z}); }
      else if (chapter === 'nile') { if (nileLevel) nileLevel.updateVisuals(elapsed); }
      else if (chapter === 'muizz') {
        if (muizzLevel) muizzLevel.update(elapsed, 0, { x: player.pos.x, y: player.pos.y, z: player.pos.z });
        animateMuizzMotes(elapsed);
      }
      else { world.update(dt, elapsed, player.pos); }
      if (chapter !== 'nile') updateRashida(dt);
    } else if (state === 'paused') {
      // Keep current pose; just billboard to camera.
      const pauseYawDiff = Math.atan2(Math.sin(cam.yaw - player.heading), Math.cos(cam.yaw - player.heading));
      hero.update(0, { speed: 0, grounded: true, vy: 0, frontView: Math.abs(pauseYawDiff) > Math.PI * 0.55, useHeading: chapter === 'muizz' }, camera);
      computeFollowCamera(0, false, false);
    } else if (state === 'won') {
      hero.group.position.copy(player.pos);
      // Comedic victory bounce/wiggle.
      const winBounce = Math.abs(Math.sin(elapsed * 7.5)) * 0.18;
      const winWiggle = Math.sin(elapsed * 10) * 0.08;
      hero.group.position.y += winBounce;
      hero.group.rotation.y = 0;
      hero.group.rotation.z = winWiggle;
      hero.setVisible(true);
      if (hero.mode !== 'win') hero.play('win', { force: true });
      hero.update(dt, { speed: 0, grounded: true, vy: 0, frontView: true, useHeading: chapter === 'muizz' }, camera);
      if (chapter === 'cairo') { if (gizaLevel) gizaLevel.update(Math.max(0, -player.pos.z), elapsed, dt, {x:player.pos.x,y:player.pos.y,z:player.pos.z}); } else if (chapter === 'aswan') { if (aswanLevel) aswanLevel.update(Math.max(0, -player.pos.z), elapsed, dt, {x:player.pos.x,y:player.pos.y,z:player.pos.z}); }
      else if (chapter === 'nile') { if (nileLevel) nileLevel.updateVisuals(elapsed); }
      else if (chapter === 'muizz') {
        if (muizzLevel) muizzLevel.update(elapsed, dt, { x: player.pos.x, y: player.pos.y, z: player.pos.z });
        animateMuizzMotes(elapsed);
      }
      else { world.update(dt, elapsed, player.pos); }
      computeFollowCamera(dt, false, true);
      if (chapter !== 'nile') updateRashida(dt);
      if (winRevealTimer > 0) {
        winRevealTimer -= dt;
        if (winRevealTimer <= 0) showWinScreen();
      }
    }

    atmosphere.update(dt, elapsed, camera, player.pos);

    // Adaptive resolution: protect frame rate on phones and integrated GPUs.
    if (!document.hidden && state === 'playing') {
      governorTime += rawDt;
      governorFrames += 1;
      if (governorTime >= 3.0) {
        lastFps = governorFrames / governorTime;
        if (lastFps < 42 && dprScale > minDprScale) {
          dprScale = Math.max(minDprScale, dprScale - 0.18);
          resize();
        }
        governorTime = 0;
        governorFrames = 0;
      }
    } else {
      governorTime = 0;
      governorFrames = 0;
    }
  }

  let lastTime = performance.now();
  let lastTitleDraw = -Infinity;

  function frame(now) {
    requestAnimationFrame(frame);
    // The menu is mostly a static backdrop + sprite hero, so ~30 fps is plenty
    // and halves GPU/compositor work on high-refresh screens.
    if (state === 'title' && now - lastTitleDraw < 30) return;
    lastTitleDraw = now;
    const rawDt = Math.min(0.1, Math.max(0.0001, (now - lastTime) / 1000));
    lastTime = now;
    const dt = Math.min(rawDt, 0.05);
    if (!document.hidden) step(dt, rawDt);
    renderer.render(scene, camera);

    if (!firstFrameRendered) {
      firstFrameRendered = true;
      // Wait one paint so the loading veil fades over a real frame.
      requestAnimationFrame(() => {
        loading.classList.add('done');
        window.setTimeout(() => loading.setAttribute('aria-hidden', 'true'), 800);
      });
    }
  }

  // ————————————————————————————— Diagnostics / QA API —————————————————————————————
  // A tiny read-only handle used by automated smoke tests and curious players.
  window.__RC__ = {
    get state() {
      return state;
    },
    get muizzRoot() {
      return muizzLevel ? muizzLevel.root : null;
    },
    get stats() {
      return {
        state,
        chapter,
        distance: Number(maxDistance.toFixed(2)),
        motes: motesCollected,
        totalMotes: world.totalMotes,
        muizz: chapter === 'muizz' ? {
          loaded: !!muizzLevel,
          coins: muizzMotesCollected,
          totalCoins: Muizz.motes.length,
          rewardsOpened: muizzRewardsOpened,
          shortcutsUsed: muizzShortcutsUsed,
          heading: Number(player.heading.toFixed(2)),
          coinsMesh: !!muizzMoteMesh,
          warn: !!(ui.muizzWarn && ui.muizzWarn.classList.contains('show')),
        } : null,
        heroId: selectedHero,
        rashida: rashida && rashida.mesh ? {
          visible: !!rashida.mesh.visible,
          shadow: !!(rashida.shadow && rashida.shadow.visible),
          x: Number(rashida.mesh.position.x.toFixed(2)),
          y: Number(rashida.mesh.position.y.toFixed(2)),
          z: Number(rashida.mesh.position.z.toFixed(2)),
          dist: Number(Math.hypot(rashida.mesh.position.x - player.pos.x, rashida.mesh.position.z - player.pos.z).toFixed(2)),
          ahead: Number(((-Math.sin(player.heading)) * (rashida.mesh.position.x - player.pos.x) + (-Math.cos(player.heading)) * (rashida.mesh.position.z - player.pos.z)).toFixed(2)),
        } : null,
        time: Number(runTime.toFixed(2)),
        fps: Number(lastFps.toFixed(1)),
        dpr: Number(effectiveDpr().toFixed(2)),
        dprScale,
        titleBackdrop: document.body.classList.contains('has-title-backdrop'),
        titleBackdropImage: titleBackdrop ? (titleBackdrop.style.backgroundImage || '') : '',
        shadowAutoUpdate: renderer.shadowMap.autoUpdate,
        quality,
        touchDevice,
        fov: camera.fov,
        checkpointIsland: checkpoint.islandIndex,
        player: {
          x: Number(player.pos.x.toFixed(2)),
          y: Number(player.pos.y.toFixed(2)),
          z: Number(player.pos.z.toFixed(2)),
          vx: Number(player.vel.x.toFixed(2)),
          vy: Number(player.vel.y.toFixed(2)),
          vz: Number(player.vel.z.toFixed(2)),
          grounded: player.grounded,
          island: player.island ? player.island.index : null,
        },
        camera: {
          x: Number(camera.position.x.toFixed(2)),
          y: Number(camera.position.y.toFixed(2)),
          z: Number(camera.position.z.toFixed(2)),
          yaw: Number(cam.yaw.toFixed(2)),
        },
        hazards: world.hazards.length,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        exposure: renderer.toneMappingExposure,
      };
    },
    start: startRun,
    pause: pauseRun,
    resume: resumeRun,
    title: goTitle,
  };

  // Extended QA hooks (teleport, collect-all, raw scene handles) only exist with ?debug.
  if (new URLSearchParams(window.location.search).has('debug')) {
    window.__WORLD__ = world;
    window.__SCENE__ = scene;
    window.__THREE__ = THREE;
    window.__RENDERER__ = renderer;
    window.__CAMERA__ = camera;
    window.__RC__.warpToIsland = (index) => {
      const isl = world.islands[clamp(index, 0, world.islands.length - 1)];
      const z = isl.cz + isl.radius * 0.62;
      const y = islandSurfaceY(isl, 0, z - isl.cz);
      player.pos.set(isl.cx, y, z);
      player.vel.set(0, 0, 0);
      player.grounded = true;
      player.island = isl;
      player.heading = 0;
      player.headingTarget = 0;
      checkpoint.islandIndex = isl.index;
      checkpoint.x = isl.cx;
      checkpoint.y = y;
      checkpoint.z = z;
      maxDistance = Math.max(maxDistance, clamp(-z, 0, GOAL_DISTANCE));
      cam.focus.set(isl.cx, y + 1.25, z);
      cam.yaw = 0;
      cam.targetYaw = 0;
      hero.group.position.copy(player.pos);
      updateHud();
      return true;
    };
    window.__RC__.collectAll = () => {
      for (let i = 0; i < world.motes.length; i++) {
        if (world.collectMote(i)) motesCollected += 1;
      }
      updateHud();
      return motesCollected;
    };
    window.__RC__.debugWarp = (x, y, z, opts = {}) => {
      const px = Number(x) || 0;
      const pz = Number(z) || 0;
      const py = Number.isFinite(Number(y)) ? Number(y) : (chapter === 'muizz' && muizzLevel ? muizzLevel.groundAt(px, pz) : 0);
      player.pos.set(px, py, pz);
      player.vel.set(0, 0, 0);
      player.grounded = opts.grounded !== undefined ? !!opts.grounded : true;
      player.island = null;
      if (opts.heading !== undefined) { player.heading = opts.heading; player.headingTarget = opts.heading; }
      if (opts.yaw !== undefined) { cam.yaw = opts.yaw; cam.targetYaw = opts.yaw; }
      cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
      hero.group.position.copy(player.pos);
      hero.group.rotation.y = player.heading;
      if (chapter === 'muizz') maxDistance = Math.max(maxDistance, clamp(-player.pos.z, 0, chapterLength()));
      updateHud();
      return true;
    };
    window.__RC__.debugTick = (dt = 1 / 60, steps = 1) => {
      const d = Math.max(0.0005, Math.min(0.05, Number(dt) || 1 / 60));
      for (let i = 0; i < steps; i++) step(d, d);
      return true;
    };
    window.__RC__.debugKeys = (keys = [], down = true) => {
      for (const k of keys) {
        if (down) {
          pressed.add(k);
          if (k === 'Space' && state === 'playing') jumpBuffer = 0.16;
        } else {
          pressed.delete(k);
        }
      }
      return [...pressed];
    };
    window.__RC__.debugSetChapter = (next) => setChapter(next, { persist: false });
    window.__RC__.debugMuizzCollide = (x, z, r = 0.34, feetY = 0, fromX = null, fromZ = null) => {
      if (muizzLevel) return muizzLevel.collide(x, z, r, feetY, fromX, fromZ);
      return true;
    };
  }

  // Place the hero on the stage before the first frame.
  resetPlayerToStart();
  cam.focus.set(player.pos.x, player.pos.y + 1.25, player.pos.z);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      window.__MENU_PERF__ = { ...(window.__MENU_PERF__ || {}), menuReadyMs: Math.round(performance.now()) };
      console.info('[perf] menu ready:', window.__MENU_PERF__.menuReadyMs + 'ms');
    });
  });
  updateHud(true);
  try {
    renderer.compile(scene, camera);
  } catch (err) {
    console.warn('Shader warm-up skipped:', err);
  }
  requestAnimationFrame(frame);

  loadingSub.textContent = 'Golden hour is waiting';
}

try {
  boot();
} catch (err) {
  window.__RC_BOOT_ERR__ = err;
  console.error('Running Clouds failed to start:', err);
  const sub = document.getElementById('loadingSub');
  const loading = document.getElementById('loading');
  if (sub) sub.textContent = 'This sky needs WebGL 2 — please try a current browser.';
  if (loading) loading.classList.add('error');
}
