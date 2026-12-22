import * as T from 'three';

export const length = 720;
export const lanes = [-3.4, 0, 3.4];
export const sectionNames = ['بداية النهر', 'الضفاف الخضراء', 'كوبري قصر النيل', 'الكورنيش والقلعة'];
export const section = (d) => sectionNames[Math.min(3, Math.max(0, Math.floor(d / 180)))];

const DIFF = {
  beginner: { speed: 9.5, warn: 1.35, monsterGap: 9.0, rockGap: 34 },
  medium:   { speed: 11.0, warn: 1.0,  monsterGap: 6.8, rockGap: 27 },
  hard:     { speed: 12.5, warn: 0.7,  monsterGap: 5.0, rockGap: 22 },
};

// 150 gold coins in rows and gentle arcs between the three lanes.
export const coins = Array.from({ length: 150 }, (_, i) => {
  const d = 22 + i * 4.4;
  const row = i % 12;
  let lane = 1;
  if (row < 3) lane = 0;
  else if (row < 6) lane = 1;
  else if (row < 9) lane = 2;
  else lane = (i % 2) ? 0 : 2;
  const arc = (row >= 3 && row < 9) ? Math.sin((row - 3) / 5 * Math.PI) * 0.9 : 0;
  return { id: i, x: lanes[lane] + arc, y: 0.55, z: -d, d, lane };
});

export async function createNile(scene, baseUrl = '/assets/', opts = {}) {
  const loader = new T.TextureLoader();
  const loadTex = async (path) => {
    try {
      const t = await loader.loadAsync(path);
      t.colorSpace = T.SRGBColorSpace;
      return t;
    } catch { return null; }
  };
  const loadSet = async (folder, prefix, count) => {
    const out = [];
    for (let i = 1; i <= count; i++) out.push(await loadTex(baseUrl + folder + '/' + prefix + String(i).padStart(2, '0') + '.png'));
    return out;
  };
  const [
    boatTex, oarTex, waterTex, fishTex, houseTex, palmTex,
    lampTex, bridgeTex, towerTex, citadelTex, feluccaTex, crocTex, refTex,
  ] = await Promise.all([
    loadSet('boat16', 'boat_', 16),
    loadSet('oars', 'oar_', 8),
    loadSet('water', 'water_', 12),
    loadSet('fish', 'fish_', 16),
    loadSet('house', 'house_', 16),
    loadSet('palm', 'palm_', 16),
    loadSet('lamp-bench', 'lamp-bench_', 16),
    loadSet('qasr-el-nil-bridge', 'qasr-el-nil-bridge_', 16),
    loadSet('cairo-tower', 'cairo-tower_', 16),
    loadSet('citadel', 'citadel_', 16),
    loadSet('felucca', 'felucca_', 16),
    loadSet('crocodile', 'crocodile_', 20),
    loadTex(baseUrl + 'map-original-from-video.png'),
  ]);
  const first = (arr, idx = 0) => arr[idx] || arr.find(Boolean) || null;
  const mats = new Set(), geos = new Set(), textures = new Set();
  const trackTex = (t) => { if (t) textures.add(t); return t; };
  [...boatTex, ...oarTex, ...waterTex, ...fishTex, ...houseTex, ...palmTex,
   ...lampTex, ...bridgeTex, ...towerTex, ...citadelTex, ...feluccaTex, ...crocTex, refTex].forEach(trackTex);

  const root = new T.Group();
  const old = [scene.background, scene.fog];
  scene.add(root);
  scene.background = new T.Color(0xd8e6d2);
  scene.fog = new T.FogExp2(0xdbe5cf, 0.0085);

  const sun = new T.DirectionalLight(0xffe6b8, 1.25); sun.position.set(-45, 75, 30); root.add(sun);
  const amb = new T.AmbientLight(0xeaf3e0, 0.78); root.add(amb);
  const hemi = new T.HemisphereLight(0xf5f3d6, 0x2d5a4c, 0.55); root.add(hemi);

  const clock = { t: { value: 0 } };
  // Blue-green river with white foam streaks, matching map-original-from-video.png.
  const waterMat = new T.ShaderMaterial({
    uniforms: { t: clock.t },
    vertexShader: `varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader: `varying vec3 p;uniform float t;
    void main(){
      float d=distance(cameraPosition,p);
      float w=sin(p.z*.55+t*3.2+sin(p.x*.75+t*.8)*1.4)*.5+sin(p.z*1.3-t*2.1+p.x*.35)*.35+sin(p.x*1.9+p.z*.3+t)*.2;
      float foam=smoothstep(.52,.95,w)*(.55+.45*sin(p.z*.18+t*.9));
      float edge=smoothstep(5.5,10.5,abs(p.x));
      float bankFoam=smoothstep(.35,.85,sin(p.z*.9+t*2.4+sin(p.x*.5))*.5+.5)*edge*.55;
      vec3 deep=vec3(.075,.31,.34), mid=vec3(.14,.48,.48), light=vec3(.32,.62,.57);
      vec3 c=mix(deep,mid,smoothstep(-.6,.6,w));
      c=mix(c,light,smoothstep(2.,26.,d)*.5);
      c=mix(c,vec3(.94,.97,.93),clamp(foam*.35+bankFoam,0.,.75));
      c=mix(c,vec3(.84,.89,.81),smoothstep(55.,190.,d));
      gl_FragColor=vec4(c,1.);
    }`,
  });
  const water = new T.Mesh(new T.PlaneGeometry(30, 900), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set(0, -0.05, -360);
  root.add(water); mats.add(waterMat); geos.add(water.geometry);

  // Reference image as a soft, distant misty backdrop (hidden near the shore).
  let refBackdrop = null;
  if (refTex) {
    const m = new T.MeshBasicMaterial({ map: refTex, transparent: true, opacity: 0.42, depthWrite: false, fog: true, toneMapped: false });
    refBackdrop = new T.Mesh(new T.PlaneGeometry(120, 180), m);
    refBackdrop.position.set(0, 42, -820);
    root.add(refBackdrop); mats.add(m); geos.add(refBackdrop.geometry);
  }

  let seed = 421, rand = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
  const dummy = new T.Object3D(), col = new T.Color();
  const box = new T.BoxGeometry(), cyl = new T.CylinderGeometry(1, 1, 1, 8), cone = new T.ConeGeometry(1, 1, 7), dode = new T.DodecahedronGeometry(1, 0), sph = new T.SphereGeometry(1, 10, 7);
  [box, cyl, cone, dode, sph].forEach(g => geos.add(g));

  function makeInstanced(geo, color, items) {
    const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    const mesh = new T.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, col.set(it.c ?? color));
    });
    mesh.computeBoundingSphere();
    root.add(mesh); mats.add(mat); geos.add(geo);
    return mesh;
  }

  // Banks, green hills and grey rocks along both shores.
  const bank = [], trunks = [], canopies = [], hills = [], shoreRocks = [];
  const green = [0x2e6b43, 0x3f7c4a, 0x578b47, 0x275a3c];
  for (let side of [-1, 1]) {
    bank.push({ x: side * 27, y: -0.9, z: -360, sx: 46, sy: 1.8, sz: 900, c: 0x76965a });
    for (let i = 0; i < 62; i++) {
      const z = -10 - i * 11.8 - rand() * 5;
      const x = side * (11.5 + rand() * 2.2);
      shoreRocks.push({ x, y: -0.15 + rand() * 0.25, z, sx: 0.7 + rand() * 1.4, sy: 0.5 + rand() * 0.8, sz: 0.8 + rand() * 1.4, ry: rand() * 6, c: [0x7d8382, 0x929793, 0x696f70][i % 3] });
    }
    for (let i = 0; i < 46; i++) {
      const z = -12 - i * 15.4 - rand() * 7;
      const x = side * (13.8 + rand() * 5);
      const h = 7 + rand() * 6;
      trunks.push({ x, y: h / 2 - 0.2, z, sx: 0.32 + rand() * 0.25, sy: h, sz: 0.32 + rand() * 0.25, c: 0x6d5b3f });
      canopies.push({ x, y: h, z, sx: 2.8 + rand() * 2.2, sy: 0.9 + rand() * 0.5, sz: 2.8 + rand() * 2.2, c: green[i % green.length] });
    }
    for (let i = 0; i < 26; i++) {
      const z = -20 - i * 28 - rand() * 12;
      hills.push({ x: side * (38 + rand() * 34), y: 7 + rand() * 12, z, sx: 18 + rand() * 16, sy: 16 + rand() * 18, sz: 22 + rand() * 18, c: [0x4f7a58, 0x668967, 0x416b52][i % 3] });
    }
  }
  makeInstanced(box, 0x76965a, bank);
  makeInstanced(dode, 0x7d8382, shoreRocks);
  makeInstanced(cyl, 0x6d5b3f, trunks);
  makeInstanced(sph, 0x3f7c4a, canopies);
  makeInstanced(cone, 0x4f7a58, hills);

  function makeSprite(tex, scale, opts = {}) {
    const mat = new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, alphaTest: 0.02, opacity: opts.opacity ?? 1, rotation: opts.rotation || 0 });
    mats.add(mat);
    const sp = new T.Sprite(mat);
    sp.scale.set(scale[0], scale[1], 1);
    sp.position.set(opts.x || 0, opts.y || 0, opts.z || 0);
    if (opts.renderOrder) sp.renderOrder = opts.renderOrder;
    root.add(sp);
    return { sp, mat };
  }

  // Bank decorations: palms, Corniche houses, lamps & benches.
  const palms = [], houses = [], lamps = [], feluccas = [], fishes = [];
  for (let side of [-1, 1]) {
    for (let i = 0; i < 26; i++) {
      const d = 25 + i * 26 + rand() * 10;
      const o = makeSprite(first(palmTex, [4, 6, 8, 9, 12, 14][i % 6]), [5.5 + rand() * 2.5, 7 + rand() * 3], { x: side * (11.5 + rand() * 2), y: 3.3, z: -d });
      o.sp.scale.x *= side < 0 ? -1 : 1;
      palms.push(o);
    }
    for (let i = 0; i < 13; i++) {
      const d = 38 + i * 51 + rand() * 18;
      const frame = side < 0 ? [5, 9, 13][i % 3] : [7, 11, 15][i % 3];
      const o = makeSprite(first(houseTex, frame), [10 + rand() * 4, 11 + rand() * 5], { x: side * (19 + rand() * 5), y: 5, z: -d });
      if (side < 0) o.sp.scale.x *= -1;
      houses.push(o);
    }
    for (let i = 0; i < 18; i++) {
      const d = 30 + i * 38 + rand() * 8;
      const o = makeSprite(first(lampTex, [1, 5, 9, 15][i % 4]), [3.2, 3.6], { x: side * (10.8 + rand() * 0.8), y: 1.7, z: -d });
      if (side < 0) o.sp.scale.x *= -1;
      lamps.push(o);
    }
    for (let i = 0; i < 5; i++) {
      const d = 80 + i * 135 + rand() * 30;
      const dir = i % 2 ? 1 : -1;
      const o = makeSprite(first(feluccaTex, [5, 7, 12, 15][i % 4]), [8 + rand() * 2, 8 + rand() * 2], { x: side * (8 + rand() * 3), y: 3.2, z: -d });
      o.dir = dir; o.baseX = o.sp.position.x; o.baseZ = -d;
      if (side < 0) o.sp.scale.x *= -1;
      feluccas.push(o);
    }
    // Fish jump groups alongside the boat.
    for (let i = 0; i < 10; i++) {
      const o = makeSprite(first(fishTex, 0), [2.2, 2.2], { x: side * (4.5 + rand() * 4), y: -3, z: -30 - i * 68 });
      o.active = false; o.side = side; o.t = 0; o.frame = 0; o.next = 1.5 + rand() * 5;
      if (side < 0) o.flip = -1; else o.flip = 1;
      fishes.push(o);
    }
  }

  // Landmarks that grow closer as the boat advances.
  const bridge = makeSprite(first(bridgeTex, 0), [29, 12], { x: 0, y: 5.4, z: -360 });
  const lionL = makeSprite(first(bridgeTex, 8), [3.6, 3.6], { x: -11.5, y: 1.7, z: -356 });
  const lionR = makeSprite(first(bridgeTex, 8), [3.6, 3.6], { x: 11.5, y: 1.7, z: -356 });
  lionR.sp.scale.x *= -1;
  const tower = makeSprite(first(towerTex, 12), [17, 34], { x: 27, y: 16, z: -470 });
  const citadel = makeSprite(first(citadelTex, 14), [34, 26], { x: -32, y: 12, z: -635 });

  // Wooden shore dock at the finish.
  const planks = [];
  for (let i = 0; i < 15; i++) {
    for (let x = -4.8; x <= 4.8; x += 1.2) planks.push({ x, y: 0.16, z: -711 - i * 0.95, sx: 1.1, sy: 0.14, sz: 0.85, c: i % 2 ? 0xb98755 : 0xc99a66 });
  }
  makeInstanced(box, 0xb98755, planks);
  const dockPosts = [];
  for (let i = 0; i < 5; i++) for (let s of [-5.2, 5.2]) dockPosts.push({ x: s, y: -0.2, z: -712 - i * 3, sx: 0.28, sy: 1.2, sz: 0.28 });
  makeInstanced(cyl, 0x8a5a34, dockPosts);
  const shoreSand = new T.Mesh(new T.PlaneGeometry(120, 90), new T.MeshStandardMaterial({ color: 0xe2c692, roughness: 0.95 }));
  shoreSand.rotation.x = -Math.PI / 2; shoreSand.position.set(0, 0.02, -780);
  root.add(shoreSand); mats.add(shoreSand.material); geos.add(shoreSand.geometry);

  // Player boat and oars (stern to camera => sprite rotated 180 deg).
  const boat = makeSprite(first(boatTex, 0), [3.8, 3.8], { y: 0.5, renderOrder: 5 });
  boat.mat.rotation = Math.PI;
  const oars = makeSprite(first(oarTex, 4), [3.4, 3.4], { y: 0.35, z: 0.35, renderOrder: 4 });
  const wake = makeSprite(first(waterTex, 2), [3.4, 2.2], { y: 0.12, z: 1.7, renderOrder: 3 });
  const splash = makeSprite(first(waterTex, 5), [2.6, 2.6], { y: 0.2, z: 1.2, renderOrder: 6 });
  splash.sp.visible = false;

  // Coins (shared geometry & material, hidden when collected).
  const coinGeo = new T.TorusGeometry(0.28, 0.09, 8, 16);
  const coinMat = new T.MeshStandardMaterial({ color: 0xffcf4a, emissive: 0xff9b24, emissiveIntensity: 0.75, roughness: 0.25, metalness: 0.6 });
  geos.add(coinGeo); mats.add(coinMat);
  const coinMeshes = coins.map((c) => {
    const m = new T.Mesh(coinGeo, coinMat);
    m.position.set(c.x, c.y, c.z);
    m.renderOrder = 7;
    root.add(m);
    return m;
  });

  // River rocks in lanes (avoid or jump over).
  const rockGeo = new T.DodecahedronGeometry(1, 0);
  const rockMat = new T.MeshStandardMaterial({ color: 0x878e8c, roughness: 0.95 });
  geos.add(rockGeo); mats.add(rockMat);
  const rockFoamTex = first(waterTex, 6);
  const riverRocks = [];
  {
    const cfg = DIFF[opts.difficulty] || DIFF.medium;
    for (let d = 55; d < 695; d += cfg.rockGap + rand() * 10) {
      const lane = Math.floor(rand() * 3);
      const m = new T.Mesh(rockGeo, rockMat);
      m.position.set(lanes[lane], 0.28, -d);
      m.scale.set(1.15 + rand() * 0.35, 0.72 + rand() * 0.2, 1.1 + rand() * 0.3);
      m.rotation.set(rand(), rand() * 6, rand() * 0.3);
      root.add(m);
      const foam = makeSprite(rockFoamTex, [2.8, 2.8], { x: lanes[lane], y: 0.12, z: -d, renderOrder: 2 });
      riverRocks.push({ mesh: m, foam, x: lanes[lane], d, hit: false });
    }
  }

  // Water monsters: whirlpool/bubble warning, then a head rises and lunges.
  const monster = makeSprite(first(crocTex, 14), [3.2, 3.2], { y: -3, renderOrder: 8 });
  monster.sp.visible = false;
  const warnWhirl = makeSprite(first(waterTex, 0), [3.4, 3.4], { y: 0.14, renderOrder: 3 });
  const warnBubbles = makeSprite(first(waterTex, 4), [2.6, 2.6], { y: 0.35, renderOrder: 3 });
  warnWhirl.sp.visible = false; warnBubbles.sp.visible = false;

  // Big crocodile chasing the boat toward the shore.
  const chaser = makeSprite(first(boatTex, 0) && first(crocTex, 19), [5.4, 5.4], { y: 0.7, renderOrder: 6 });
  chaser.sp.visible = false;

  let profile = DIFF[opts.difficulty] || DIFF.medium;
  let diffKey = DIFF[opts.difficulty] ? opts.difficulty : 'medium';
  let laneIndex = 1, laneX = lanes[1], hopY = 0, hopVel = 0, tilt = 0;
  let distance = 0, speed = profile.speed, slowT = 0, shakeT = 0, laneCooldown = 0;
  let monsterState = 'idle', monsterT = 0, monsterLane = 1, monsterD = 0, monsterHit = false, nextMonster = 4.5;
  let score = 0, finished = false, docked = false, splashT = 0, rowPhase = 0;
  const playerPos = new T.Vector3(0, 0, 0);

  function setDifficulty(d) {
    if (!DIFF[d] || d === diffKey) return;
    diffKey = d; profile = DIFF[d];
  }

  function spawnMonster() {
    monsterState = 'warn'; monsterT = 0; monsterHit = false;
    monsterLane = rand() < 0.65 ? laneIndex : Math.floor(rand() * 3);
    monsterD = distance + 18 + rand() * 8;
    warnWhirl.sp.position.set(lanes[monsterLane], 0.14, -monsterD);
    warnBubbles.sp.position.set(lanes[monsterLane], 0.35, -monsterD);
    warnWhirl.sp.visible = true; warnBubbles.sp.visible = true;
    monster.sp.position.set(lanes[monsterLane], -3, -monsterD);
    monster.sp.visible = false;
  }

  function reset() {
    laneIndex = 1; laneX = lanes[1]; hopY = 0; hopVel = 0; tilt = 0;
    distance = 0; speed = profile.speed; slowT = 0; shakeT = 0; laneCooldown = 0;
    monsterState = 'idle'; monsterT = 0; monsterHit = false; nextMonster = 4.5;
    score = 0; finished = false; docked = false; splashT = 0;
    monster.sp.visible = false; warnWhirl.sp.visible = false; warnBubbles.sp.visible = false;
    chaser.sp.visible = false; splash.sp.visible = false;
    for (let i = 0; i < coinMeshes.length; i++) coinMeshes[i].visible = true;
    for (const r of riverRocks) r.hit = false;
    playerPos.set(0, 0, 0);
  }

  function stepBoat(dt, input, time) {
    if (finished || dt <= 0) return { distance, score, hitMonster: false, hitRock: false, docked, finished };
    dt = Math.min(dt, 0.05);
    clock.t.value = time;
    laneCooldown = Math.max(0, laneCooldown - dt);
    slowT = Math.max(0, slowT - dt);
    shakeT = Math.max(0, shakeT - dt);

    // Lane switching (3 lanes) with a visible boat lean.
    if (input.laneDelta && laneCooldown <= 0 && distance < 706) {
      laneIndex = Math.max(0, Math.min(2, laneIndex + input.laneDelta));
      laneCooldown = 0.24;
      tilt = -input.laneDelta * 0.28;
    }
    tilt *= Math.max(0, 1 - dt * 5);
    laneX += (lanes[laneIndex] - laneX) * Math.min(1, dt * 9);

    // Jump / hop over rocks.
    if (input.jump && hopY <= 0.02) {
      hopVel = 8.6;
      splashT = 0.45;
    }
    if (hopY > 0 || hopVel > 0) {
      hopVel -= 24 * dt;
      hopY += hopVel * dt;
      if (hopY <= 0) { hopY = 0; hopVel = 0; splashT = 0.5; }
    }

    speed = profile.speed * (slowT > 0 ? 0.55 : 1);
    if (distance < 710) distance += speed * dt;
    if (distance >= 710) { distance = 710; docked = true; }
    playerPos.set(laneX, hopY, -distance);

    // Boat pose: alternating rowing / tilt / splash frames from boat16 & oars.
    rowPhase += dt * (slowT > 0 ? 5 : 9);
    const rowFrame = hopY > 0.3 ? 12 : (Math.floor(rowPhase) % 2 === 0 ? 8 : 9);
    boat.mat.map = first(boatTex, rowFrame) || first(boatTex, 0);
    boat.mat.rotation = Math.PI + tilt * 0.16 + Math.sin(time * 3.2) * 0.02;
    boat.sp.position.set(laneX + (shakeT > 0 ? Math.sin(time * 45) * 0.14 : 0), 0.5 + hopY, -distance + 0.55);
    oars.sp.position.set(laneX, 0.35 + hopY, -distance + 0.9);
    oars.mat.map = first(oarTex, Math.floor(rowPhase) % 2 === 0 ? 4 : 5);
    oars.sp.scale.x = (Math.floor(rowPhase) % 2 === 0 ? 1 : -1) * 3.4;
    wake.sp.position.set(laneX, 0.12, -distance + 2.2);
    wake.sp.scale.set(3.2 + Math.sin(time * 8) * 0.35, 2.1 + Math.sin(time * 6) * 0.25, 1);
    wake.mat.map = first(waterTex, 2 + (Math.floor(time * 8) % 3));
    splashT = Math.max(0, splashT - dt);
    splash.sp.visible = splashT > 0;
    if (splashT > 0) {
      splash.sp.position.set(laneX, 0.25 + hopY * 0.4, -distance + 1.3);
      splash.sp.scale.setScalar(2.2 + (0.5 - splashT) * 2.2);
      splash.mat.map = first(waterTex, splashT > 0.25 ? 5 : 6);
    }

    // Coins collection.
    let coinsGot = 0;
    for (let i = 0; i < coins.length; i++) {
      const m = coinMeshes[i];
      if (!m.visible) continue;
      const c = coins[i];
      if (Math.abs(c.d - distance) > 2.0) continue;
      if (Math.abs(c.x - laneX) < 1.45 && hopY < 2.3) {
        m.visible = false; score++; coinsGot++;
      }
    }
    for (let i = 0; i < coinMeshes.length; i++) {
      const c = coins[i];
      if (!coinMeshes[i].visible) continue;
      if (Math.abs(c.d - distance) < 26) {
        coinMeshes[i].rotation.y = time * 2.2 + i;
        coinMeshes[i].position.y = c.y + Math.sin(time * 3 + i) * 0.1;
      }
    }

    // Rock collisions (slow + shake unless jumped over).
    let hitRock = false;
    for (const r of riverRocks) {
      if (r.hit || Math.abs(r.d - distance) > 1.6) continue;
      if (Math.abs(r.x - laneX) < 1.45 && hopY < 0.95) {
        r.hit = true; hitRock = true; slowT = 0.9; shakeT = 0.35;
        r.foam.sp.visible = true;
      }
    }

    // Water monster logic.
    let hitMonster = false;
    if (monsterState === 'idle') {
      nextMonster -= dt;
      if (nextMonster <= 0 && distance < 665) spawnMonster();
    } else {
      monsterT += dt;
      const whirlFrames = [0, 6, 11];
      warnWhirl.mat.map = first(waterTex, whirlFrames[Math.floor(monsterT * 10) % 3]);
      const bob = Math.sin(time * 12) * 0.16;
      warnBubbles.sp.position.y = 0.4 + bob;
      if (monsterState === 'warn' && monsterT >= profile.warn) {
        monsterState = 'lunge'; monsterT = 0;
        warnWhirl.sp.visible = false; warnBubbles.sp.visible = false;
        monster.sp.visible = true;
      } else if (monsterState === 'lunge') {
        const rise = Math.min(1, monsterT / 0.22);
        monster.sp.position.set(lanes[monsterLane], -2.6 + rise * 3.2, -monsterD + Math.min(1.8, monsterT * 4));
        monster.mat.map = first(crocTex, monsterT < 0.3 ? 14 : 15);
        if (!monsterHit && monsterT > 0.14 && monsterT < 0.62 &&
            Math.abs(monsterD - distance) < 2.6 && Math.abs(lanes[monsterLane] - laneX) < 1.5 && hopY < 1.0) {
          monsterHit = true; hitMonster = true; shakeT = 0.4;
        }
        if (monsterT > 0.75) {
          monsterState = 'idle'; monsterT = 0;
          monster.sp.visible = false;
          nextMonster = profile.monsterGap * (0.8 + rand() * 0.45);
        }
      }
    }

    // Fish jumping in small groups around the boat (harmless).
    for (const f of fishes) {
      if (!f.active) {
        f.next -= dt;
        if (f.next <= 0 && Math.abs(f.sp.position.z - (-distance)) < 22) {
          f.active = true; f.t = 0; f.frame = 0;
          f.sp.visible = true;
          f.sp.position.set(laneX + f.side * (4.2 + rand() * 2.5), 0, -distance - 6 - rand() * 10);
        }
      } else {
        f.t += dt;
        f.frame = Math.min(15, Math.floor(f.t * 11));
        f.mat.map = first(fishTex, f.frame);
        f.sp.scale.set((f.flip < 0 ? -1 : 1) * 2.0, 2.0, 1);
        f.sp.position.y = Math.sin(Math.min(1, f.t / 0.85) * Math.PI) * 2.1;
        if (f.t > 0.9) { f.active = false; f.sp.visible = false; f.next = 4 + rand() * 8; }
      }
    }

    // Feluccas drift gently alongside, never colliding.
    for (const f of feluccas) {
      f.sp.position.x = f.baseX + Math.sin(time * 0.35 + f.baseZ) * 1.2;
      f.sp.position.z = f.baseZ + Math.sin(time * 0.25 + f.baseZ) * 3;
    }

    // Landmark approach + final chasing crocodile.
    if (refBackdrop) refBackdrop.visible = distance < 620;
    if (distance > 575 && distance < 708) {
      chaser.sp.visible = true;
      chaser.sp.position.set(laneX * 0.5, 0.6 + Math.sin(time * 6) * 0.18, -distance + 10 - Math.min(4.5, (distance - 575) * 0.03));
    } else chaser.sp.visible = false;

    if (docked) {
      finished = true;
      boat.sp.position.set(0, 0.35, -712);
      oars.sp.visible = false;
      wake.sp.visible = false;
    }

    return { distance, score, hitMonster, hitRock, docked, finished };
  }

  function updateVisuals(time) {
    clock.t.value = time;
  }

  function dispose() {
    root.removeFromParent();
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
    for (const t of textures) t.dispose?.();
    [scene.background, scene.fog] = old;
  }

  reset();
  return {
    root, coins, length, playerPos, stepBoat, updateVisuals, reset, dispose, setDifficulty,
    get score() { return score; },
    get distance() { return distance; },
    get laneIndex() { return laneIndex; },
    get docked() { return docked; },
    get finished() { return finished; },
  };
}
