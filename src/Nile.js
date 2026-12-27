import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadBakkarAssets, createBakkarInstance, createBoatMesh, loadMagnificHero, createMagnificHeroInstance } from './Bakkar3D.js';

export const length = 720;
export const lanes = [-3.4, 0, 3.4];
export const sectionNames = ['بداية النهر', 'الضفاف الخضراء', 'منعطف النيل', 'الشاطئ الأخضر'];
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
  let heroId = opts.heroId || 'bakkar';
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
    boatTex, oarTex, waterTex, fishTex, palmTex,
    feluccaTex, crocTex, refTex, rowTex,
  ] = await Promise.all([
    loadSet('boat16', 'boat_', 16),
    loadSet('oars', 'oar_', 8),
    loadSet('water', 'water_', 12),
    loadSet('fish', 'fish_', 16),
    loadSet('palm', 'palm_', 16),
    loadSet('felucca', 'felucca_', 16),
    loadSet('crocodile', 'crocodile_', 20),
    loadTex(baseUrl + 'map-original-from-video.png'),
    loadSet('bakkar-rowing', 'bakkar_row_', 16),
  ]);
  const first = (arr, idx = 0) => arr[idx] || arr.find(Boolean) || null;
  let bakkar3d = null, boat3d = null, boat3dRoot = null;
  let newBoat = null; // { root: outer, outer, boatRoot, mixer, actions, seatOuter }
  const mats = new Set(), geos = new Set(), textures = new Set();
  const ROW_CYCLE = 1.6;
  const HERO_NILE_SCALE = 0.9;
  const SEAT_DROP = 0.42;
  const rowTimeScaleFor = (action) => {
    const clip = action && action.getClip ? action.getClip() : null;
    const d = clip && clip.duration > 0 ? clip.duration : ROW_CYCLE;
    return d / ROW_CYCLE;
  };
  const trackTex = (t) => { if (t) textures.add(t); return t; };
  [...boatTex, ...oarTex, ...waterTex, ...fishTex, ...palmTex,
   ...feluccaTex, ...crocTex, refTex, ...rowTex].forEach(trackTex);

  const root = new T.Group();
  const old = [scene.background, scene.fog];
  scene.add(root);
  scene.background = new T.Color(0x8fc4e8);
  scene.fog = new T.FogExp2(0xc9dec9, 0.0068);

  // New boat GLB (Row + Bob + Seat_Player). Works for all players.
  // The raw boat length runs along X; rotate +90deg around Y so the bow (+X)
  // points down the river (-Z) and the oars sit on the X sides. Movement and
  // lane tilt live on an outer Group; the inner boat keeps its own transform.
  try {
    const gltf = await new GLTFLoader().loadAsync(baseUrl + 'Boat_Row_Bob.glb');
    const boatRoot = gltf.scene;
    const box = new T.Box3().setFromObject(boatRoot);
    const size = new T.Vector3(); box.getSize(size);
    const targetLen = 3.2; // fits lane while leaving room for oars
    const s = targetLen / Math.max(0.001, Math.max(size.x, size.y, size.z));
    boatRoot.scale.setScalar(s);
    boatRoot.rotation.y = Math.PI / 2; // bow +X -> -Z (forward); oars on X sides
    boatRoot.updateMatrixWorld(true);
    // Recenter horizontally and put hull on waterline.
    const box2 = new T.Box3().setFromObject(boatRoot);
    const center = new T.Vector3(); box2.getCenter(center);
    boatRoot.position.x -= center.x;
    boatRoot.position.z -= center.z;
    boatRoot.position.y -= box2.min.y; // sit on waterline (y=0 local)
    boatRoot.updateMatrixWorld(true);

    const outer = new T.Group();
    outer.add(boatRoot);
    outer.updateMatrixWorld(true);

    const mixer = new T.AnimationMixer(boatRoot);
    const actions = {};
    for (const clip of (gltf.animations || [])) actions[clip.name] = mixer.clipAction(clip);
    // Boat Bob also rotates BoatRoot/oars out of phase with the hero; float and
    // bob are driven by the outer Group so only Row animates the boat here.
    if (actions.Bob) actions.Bob.stop();
    if (actions.Row) {
      actions.Row.setLoop(T.LoopRepeat, Infinity);
      actions.Row.timeScale = rowTimeScaleFor(actions.Row);
      actions.Row.play();
    }

    let seat = null;
    boatRoot.traverse((o) => { if (o.name === 'Seat_Player') seat = o; });
    let seatOuter = new T.Vector3(0.3041, 1.0138, -0.0510);
    if (seat) {
      const sw = new T.Vector3();
      seat.getWorldPosition(sw);
      seatOuter = outer.worldToLocal(sw);
    }

    newBoat = { root: outer, outer, boatRoot, mixer, actions, seat, seatOuter };
    root.add(outer);
  } catch (err) {
    console.warn('[Nile] Boat_Row_Bob.glb failed, using fallback', err);
    newBoat = null;
  }

  // 3D hero seated in the boat (separate player file, works for all supported
  // heroes). Placed in the outer Group from Seat_Player's position only, never
  // parented under it, so the hero stays straight while the outer Group tilts.
  const seatHero = { inst: null, id: null };
  let seatHeroLoadToken = 0;

  function attachSeatHero(inst, hid) {
    // Nile plays only the baked Row clip; Run/Idle/Jump/Hit stay completely off.
    for (const [name, action] of Object.entries(inst.actions)) {
      if (name !== 'Row') action.stop();
    }
    const g = inst.group;
    g.position.copy(newBoat.seatOuter);
    g.position.y -= SEAT_DROP;
    g.rotation.set(0, Math.PI, 0); // back to camera, facing the bow (-Z)
    g.scale.multiplyScalar(HERO_NILE_SCALE);

    const row = inst.actions.Row;
    const boatRow = newBoat.actions.Row;
    if (row) {
      row.reset();
      row.setLoop(T.LoopRepeat, Infinity);
      row.clampWhenFinished = false;
      row.timeScale = rowTimeScaleFor(row);
      row.play();
      // Same phase as the boat Row action.
      row.time = boatRow ? (boatRow.time % Math.max(1e-4, row.getClip().duration || ROW_CYCLE)) : 0;
    }
    newBoat.outer.add(g);
    newBoat.hero = inst;
    seatHero.inst = inst;
    seatHero.id = hid;
    inst.mixer.update(0);
  }

  async function loadSeatHero(id) {
    if (!newBoat) return;
    if (seatHero.inst && seatHero.id === id) return;
    const hid = (id === 'girl' ? 'girl' : id === 'bobo' ? 'bobo' : id === 'bakkar' ? 'bakkar' : null);
    if (!hid) return;
    const token = ++seatHeroLoadToken;
    try {
      await loadMagnificHero(hid, baseUrl);
      if (token !== seatHeroLoadToken) return;
      const inst = createMagnificHeroInstance(hid);
      if (!inst) return;
      if (!inst.actions.Row) { console.warn('[Nile] Row clip missing for', hid); return; }
      if (seatHero.inst) {
        try { seatHero.inst.mixer.stopAllAction(); } catch {}
        try { newBoat.outer.remove(seatHero.inst.group); } catch {}
      }
      attachSeatHero(inst, hid);
    } catch (err) { console.warn('[Nile] seat hero failed', id, err); }
  }
  if (newBoat && opts.heroId) await loadSeatHero(opts.heroId);

  // 3D rowboat STL + animated Bakkar GLB (fallback for old path).
  try {
    const assets = await loadBakkarAssets(baseUrl.replace(/assets\/?$/, 'models/'));
    if (assets && heroId === 'bakkar' && !newBoat) {
      boat3dRoot = new T.Group();
      boat3d = createBoatMesh();
      bakkar3d = createBakkarInstance();
      if (boat3d && bakkar3d) {
        boat3dRoot.add(boat3d);
        bakkar3d.group.scale.setScalar(0.72);
        bakkar3d.group.position.set(0, 0.12, -0.05);
        bakkar3d.group.rotation.y = Math.PI; // face away from camera (down river)
        // Seated pose: bend hips/knees; rowing arms are animated per stroke.
        const b = bakkar3d.bones;
        if (b['mixamorig:LeftUpLeg']) b['mixamorig:LeftUpLeg'].rotation.x = -1.15;
        if (b['mixamorig:RightUpLeg']) b['mixamorig:RightUpLeg'].rotation.x = -1.15;
        if (b['mixamorig:LeftLeg']) b['mixamorig:LeftLeg'].rotation.x = 1.35;
        if (b['mixamorig:RightLeg']) b['mixamorig:RightLeg'].rotation.x = 1.35;
        boat3dRoot.add(bakkar3d.group);
        root.add(boat3dRoot);
      }
    }
  } catch { bakkar3d = null; boat3d = null; boat3dRoot = null; }

  const sun = new T.DirectionalLight(0xffe6b8, 1.25); sun.position.set(-45, 75, 30); root.add(sun);
  const amb = new T.AmbientLight(0xeaf3e0, 0.78); root.add(amb);
  const hemi = new T.HemisphereLight(0xf5f3d6, 0x2d5a4c, 0.55); root.add(hemi);

  const clock = { t: { value: 0 } };
  function waveHeight(x, z, t) {
    return Math.sin(z * 0.85 + t * 2.3 + Math.sin(x * 0.7 + t * 0.4) * 1.4) * 0.075
      + Math.sin(x * 2.1 - z * 0.55 + t * 1.5) * 0.035;
  }

  // 3D fish around the boat (lazy-loaded)
  const fishGroup = new T.Group();
  fishGroup.name = 'nile-fish3d';
  root.add(fishGroup);
  const fish3d = [];
  (async function loadFish3D() {
    const files = ['common-carp.glb', 'channel-catfish.glb', 'european-perch.glb', 'bluegill.glb'];
    const loader = new GLTFLoader();
    const loaded = await Promise.all(files.map(async (f) => {
      try { return (await loader.loadAsync(baseUrl + 'fish3d/' + f)).scene; } catch { return null; }
    }));
    const templates = loaded.filter(Boolean);
    if (!templates.length) return;
    for (let i = 0; i < 10; i++) {
      const src = templates[i % templates.length];
      const m = src.clone(true);
      m.scale.setScalar(0.18 + (i % 3) * 0.04);
      m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
      fishGroup.add(m);
      fish3d.push({
        m,
        phase: Math.random() * Math.PI * 2,
        radius: 2.0 + (i % 4) * 0.9,
        speed: 0.45 + Math.random() * 0.45,
        dir: i % 2 ? 1 : -1,
        jumpT: -Math.random() * 7,
        jumpDur: 1.0 + Math.random() * 0.35,
        yOff: -0.22 - (i % 3) * 0.12,
        zOff: (i % 5) * 1.8,
      });
    }
  })().catch(() => {});
  // Warm blue sky with soft clouds and golden horizon light (reference look).
  const skyMat = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    vertexShader: `varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 v;
    float hash(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    void main(){
      float h=max(v.y,0.);
      vec3 top=vec3(.22,.55,.85), mid=vec3(.56,.78,.94), hor=vec3(1.,.88,.72);
      vec3 c=mix(hor,mid,smoothstep(0.,.25,h));
      c=mix(c,top,smoothstep(.2,.85,h));
      // warm sun glow upper-left
      float s=max(dot(v,normalize(vec3(-.45,.35,-.82))),0.);
      c+=vec3(1.,.85,.55)*pow(s,22.)*.65+vec3(1.,.9,.68)*pow(s,4.)*.16;
      // soft clouds
      vec2 u=v.xz/(v.y+.35)*2.2;
      float cl=noise(u)*.55+noise(u*2.3+3.1)*.3+noise(u*5.1)*.15;
      float cloud=smoothstep(.56,.78,cl)*smoothstep(.04,.28,h);
      c=mix(c,vec3(1.,.97,.9),cloud*.72);
      gl_FragColor=vec4(c,1.);
    }`,
  });
  const sky = new T.Mesh(new T.SphereGeometry(420, 32, 18), skyMat);
  root.add(sky); mats.add(skyMat); geos.add(sky.geometry);

  // Realistic Nile water: deep blue swells, green shallows at the banks,
  // golden sun glints on wave crests and soft white foam (no flat dash flecks).
  const waterMat = new T.ShaderMaterial({
    uniforms: { t: clock.t },
    vertexShader: `varying vec3 p;varying float h;uniform float t;
    void main(){vec4 wp=modelMatrix*vec4(position,1.);p=wp.xyz;
    h=sin(p.z*.85+t*2.3+sin(p.x*.7+t*.4)*1.4)*.075+sin(p.x*2.1-p.z*.55+t*1.5)*.035;
    wp.y+=h;gl_Position=projectionMatrix*viewMatrix*wp;}`,
    fragmentShader: `varying vec3 p;varying float h;uniform float t;
    float hash(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    void main(){
      float d=distance(cameraPosition,p);
      vec2 uv=vec2(p.x*1.15,p.z*.9+t*2.9);
      // Layered directional swells + small wind ripples
      float w1=sin(uv.y*1.05+sin(uv.x*.55)*1.3)*.5+.5;
      float w2=sin(uv.y*2.2-uv.x*.75+t*.9)*.5+.5;
      float n1=noise(uv*.48),n2=noise(uv*1.7+vec2(t*.2,0.)),n3=noise(uv*4.3-vec2(0.,t*.7));
      float ripple=w1*.34+w2*.2+n1*.2+n2*.16+n3*.1;
      vec3 deep=vec3(.025,.20,.31),mid=vec3(.06,.39,.50),shallow=vec3(.12,.50,.46);
      vec3 c=mix(deep,mid,smoothstep(.22,.78,ripple));
      float edge=smoothstep(4.2,10.8,abs(p.x));
      c=mix(c,shallow,edge*.58);
      // Golden sun glints concentrated on wave crests, upper-left sun path
      float sunLane=1.-smoothstep(1.,9.,abs(p.x+3.5));
      float crest=smoothstep(.62,.92,ripple)*pow(n3,1.5);
      c+=vec3(1.,.84,.52)*crest*(.45+1.55*sunLane);
      // Soft white foam only on the sharpest crests and along the banks
      float foam=smoothstep(.84,.98,w2*.45+n3*.55)*.22;
      float shore=smoothstep(8.6,11.2,abs(p.x))*(.45+.55*sin(p.z*1.5+t*2.8+sin(p.x*2.)))*.45;
      c=mix(c,vec3(.96,.98,.96),clamp(foam+shore,0.,.62));
      // Warm hazy reflection toward the horizon
      c=mix(c,vec3(.70,.82,.86),smoothstep(55.,210.,d)*.55);
      gl_FragColor=vec4(c,1.);
    }`,
  });
  const water = new T.Mesh(new T.PlaneGeometry(24, 900, 48, 220), waterMat);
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

  // Natural green banks: sandy waterline, grass slope, reeds, bushes,
  // clustered trees (never flat mushroom canopies) and distant green hills.
  const bank = [], sandEdge = [], trunks = [], canopies = [], hills = [], shoreRocks = [], reeds = [], bushes = [];
  const green = [0x2e6b43, 0x3f7c4a, 0x578b47, 0x275a3c, 0x6a9a4e];
  for (let side of [-1, 1]) {
    // sloping grass bank rising away from the water (rotated box)
    bank.push({ x: side * 24, y: 0.4, z: -360, sx: 30, sy: 2.6, sz: 900, rz: side * -0.10, c: 0x5d8a4c });
    bank.push({ x: side * 46, y: 1.6, z: -360, sx: 34, sy: 4.5, sz: 900, rz: side * -0.06, c: 0x4c7a48 });
    // pale sandy strip exactly at the waterline
    sandEdge.push({ x: side * 11.6, y: -0.12, z: -360, sx: 3.4, sy: 0.35, sz: 900, rz: side * -0.05, c: 0xdcc08d });
    for (let i = 0; i < 70; i++) {
      const z = -8 - i * 10.4 - rand() * 5;
      const x = side * (10.6 + rand() * 1.6);
      shoreRocks.push({ x, y: -0.12 + rand() * 0.22, z, sx: 0.6 + rand() * 1.2, sy: 0.45 + rand() * 0.7, sz: 0.7 + rand() * 1.2, ry: rand() * 6, c: [0x7d8382, 0x929793, 0x696f70][i % 3] });
    }
    // reeds / papyrus tufts at the water edge
    for (let i = 0; i < 130; i++) {
      const z = -6 - i * 5.6 - rand() * 3;
      const x = side * (10.1 + rand() * 1.1);
      const h = 1.4 + rand() * 1.3;
      reeds.push({ x, y: h / 2 - 0.1, z, sx: 0.16 + rand() * 0.14, sy: h, sz: 0.16 + rand() * 0.14, rz: (rand() - 0.5) * 0.22, c: [0x4a7d3a, 0x5d8f42, 0x3c6e38][i % 3] });
    }
    // round bushes on the grass slope
    for (let i = 0; i < 80; i++) {
      const z = -10 - i * 9.2 - rand() * 6;
      const x = side * (13.5 + rand() * 7);
      const r = 0.9 + rand() * 1.5;
      bushes.push({ x, y: 0.5 + rand() * 0.8, z, sx: r, sy: r * 0.78, sz: r, ry: rand() * 6, c: green[i % green.length] });
    }
    // trees: tapered trunk + cluster of 3 offset crowns (organic, not mushroom)
    for (let i = 0; i < 44; i++) {
      const z = -14 - i * 16.2 - rand() * 8;
      const x = side * (15 + rand() * 8);
      const h = 6.5 + rand() * 5;
      trunks.push({ x, y: h / 2, z, sx: 0.30 + rand() * 0.22, sy: h, sz: 0.30 + rand() * 0.22, rz: (rand() - 0.5) * 0.08, c: 0x6d5b3f });
      for (let k = 0; k < 3; k++) {
        const r = 1.7 + rand() * 1.3;
        canopies.push({
          x: x + (rand() - 0.5) * 2.4, y: h + 0.6 + rand() * 1.6, z: z + (rand() - 0.5) * 2.4,
          sx: r, sy: r * (0.82 + rand() * 0.3), sz: r, ry: rand() * 6,
          c: green[(i + k) % green.length],
        });
      }
    }
    for (let i = 0; i < 26; i++) {
      const z = -20 - i * 28 - rand() * 12;
      hills.push({ x: side * (42 + rand() * 36), y: 6 + rand() * 11, z, sx: 20 + rand() * 18, sy: 15 + rand() * 17, sz: 24 + rand() * 18, c: [0x4f7a58, 0x668967, 0x416b52][i % 3] });
    }
  }
  makeInstanced(box, 0x5d8a4c, bank);
  makeInstanced(box, 0xdcc08d, sandEdge);
  makeInstanced(dode, 0x7d8382, shoreRocks);
  makeInstanced(cone, 0x4a7d3a, reeds);
  makeInstanced(sph, 0x3f7c4a, bushes);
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

  // Bank decorations: palm trees on the green banks (no city, no landmarks).
  const palms = [], feluccas = [], fishes = [];
  for (let side of [-1, 1]) {
    for (let i = 0; i < 26; i++) {
      const d = 25 + i * 26 + rand() * 10;
      const o = makeSprite(first(palmTex, [4, 6, 8, 9, 12, 14][i % 6]), [5.5 + rand() * 2.5, 7 + rand() * 3], { x: side * (11.5 + rand() * 2), y: 3.3, z: -d });
      o.sp.scale.x *= side < 0 ? -1 : 1;
      palms.push(o);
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

  // GPU rowing warp: rotates the arm+oar regions around the shoulder/oarlock
  // pivots while the hull stays steady. Because hands, forearms and oars share
  // the same rotation, the hands stay glued to the handles at every frame and
  // the blades visibly dip into the water on the pull and lift on recovery.
  const warpVert = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
  const warpFrag = `varying vec2 vUv;
  uniform sampler2D mapA,mapB;
  uniform float blend,stroke,pull,lean,pivotX,pivotY,swing,scaleY;
  void main(){
    vec2 uv=vec2(vUv.x, scaleY<0. ? 1.-vUv.y : vUv.y);
    // Whole-body lean: forward on reach (stroke<0), back on the pull (stroke>0),
    // pivoting around the boat's waterline.
    vec2 p=uv-vec2(.5,.055);
    float cl=cos(lean),sl=sin(lean);
    p=mat2(cl,-sl,sl,cl)*p+vec2(.5,.055);
    // Full rowing cycle for BOTH arms + oars as one rigid unit around the
    // shoulders: reach forward/out, then sweep back + bend inward toward the
    // chest with the blade dipping into the water. Hands stay on the handles.
    float side=sign(p.x-.5);
    float mask=smoothstep(.06,.20,abs(p.x-.5))*smoothstep(.06,.20,p.y);
    vec2 pivot=vec2(.5+side*pivotX,pivotY);
    vec2 q=p-pivot;
    float a=-side*stroke*swing*mask;
    float ca=cos(a),sa=sin(a);
    q=mat2(ca,-sa,sa,ca)*q;
    // Elbow bend: hands + forearms + oar handles move inward and down together.
    q.x-=side*pull*0.085*mask;
    q.y-=pull*0.065*mask;
    vec2 suv=clamp(pivot+q,0.,1.);
    vec4 ca4=texture2D(mapA,suv),cb4=texture2D(mapB,suv);
    gl_FragColor=mix(ca4,cb4,blend);
    #include <colorspace_fragment>
  }`;
  function makeWarpedMesh(texA, texB, w, h, renderOrder) {
    const mat = new T.ShaderMaterial({
      uniforms: {
        mapA: { value: texA }, mapB: { value: texB || texA },
        blend: { value: 0 }, stroke: { value: 0 }, pull: { value: 0 }, lean: { value: 0 },
        pivotX: { value: 0.12 }, pivotY: { value: 0.54 },
        swing: { value: 0.44 }, scaleY: { value: h },
      },
      vertexShader: warpVert, fragmentShader: warpFrag,
      transparent: true, depthWrite: false, side: T.DoubleSide,
    });
    mats.add(mat);
    const mesh = new T.Mesh(new T.PlaneGeometry(w, Math.abs(h)), mat);
    mesh.renderOrder = renderOrder;
    root.add(mesh);
    geos.add(mesh.geometry);
    return { mesh, mat };
  }

  // Bakkar's rowing frames: boy, hull and both oars in one composite.
  // In bakkar_row_01..04 the hull bottom sits at ~0.947 of the canvas height;
  // anchoring that bottom just above y=0 puts the waterline at the outer hull.
  const COMPO_SCALE = 2.4, COMPO_BOTTOM = 0.447;
  const compo = makeWarpedMesh(first(rowTex, 0), first(rowTex, 1), COMPO_SCALE, COMPO_SCALE, 11);
  compo.mesh.visible = false;

  // Other heroes (Sofi, Bobo): boat_01/02 mirrored VERTICALLY (scaleY < 0),
  // never rotated 180deg, so the bow points away while the hull stays upright.
  // renderOrder 12 > hero 10 lets the hull hide the legs above the waterline.
  const BOAT_SCALE = 2.5, BOAT_BOTTOM = 0.38;
  const boat = makeWarpedMesh(first(boatTex, 0), first(boatTex, 1), BOAT_SCALE, -BOAT_SCALE, 12);
  boat.mat.uniforms.pivotX.value = 0.22;
  boat.mat.uniforms.pivotY.value = 0.48;
  boat.mat.uniforms.swing.value = 0.34;
  boat.mesh.visible = false;
  const oarL = makeSprite(first(oarTex, 0), [1.9, 1.9], { renderOrder: 4 });
  const oarR = makeSprite(first(oarTex, 0), [1.9, 1.9], { renderOrder: 4 });
  oarL.sp.visible = false;
  oarR.sp.visible = false;

  // Foam splash, small whirlpool and expanding ripple ring where each oar blade
  // enters the water, so the pull is clearly visible on the surface.
  const bladeL = makeSprite(first(waterTex, 1), [1.4, 1.4], { y: 0.1, renderOrder: 7 });
  const bladeR = makeSprite(first(waterTex, 1), [1.4, 1.4], { y: 0.1, renderOrder: 7 });
  const swirlL = makeSprite(first(waterTex, 0), [1.2, 1.2], { y: 0.09, renderOrder: 6 });
  const swirlR = makeSprite(first(waterTex, 0), [1.2, 1.2], { y: 0.09, renderOrder: 6 });
  const ringGeo = new T.RingGeometry(0.34, 0.42, 20);
  const ringMat = new T.MeshBasicMaterial({ color: 0xf2fbff, transparent: true, opacity: 0.5, depthWrite: false, side: T.DoubleSide });
  geos.add(ringGeo); mats.add(ringMat);
  const ringL = new T.Mesh(ringGeo, ringMat.clone()), ringR = new T.Mesh(ringGeo, ringMat.clone());
  for (const r of [ringL, ringR]) {
    r.rotation.x = -Math.PI / 2; r.position.y = 0.075; r.renderOrder = 5;
    r.visible = false; root.add(r);
    mats.add(r.material);
  }

  const wake = makeSprite(first(waterTex, 2), [2.2, 1.5], { y: 0.12, z: 1.7, renderOrder: 3 });
  const wakeSwirl = makeSprite(first(waterTex, 6), [1.5, 1.5], { y: 0.1, z: 2.0, renderOrder: 3 });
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
  let score = 0, finished = false, docked = false, splashT = 0, rowPhase = 0, strokePhase = 0;
  const playerPos = new T.Vector3(0, 0, 0);

  function setDifficulty(d) {
    if (!DIFF[d] || d === diffKey) return;
    diffKey = d; profile = DIFF[d];
  }
  const useNewBoat = () => !!newBoat;
  const use3D = () => !useNewBoat() && !!bakkar3d && heroId === 'bakkar';
  // True when Nile renders the player itself (3D seated hero or legacy rowing frames).
  const usesRowingFrames = () => !docked && ((useNewBoat() && !!seatHero.inst) || (!useNewBoat() && heroId === 'bakkar' && !!first(rowTex, 0)));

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

  async function setHero(id) {
    heroId = id || 'bakkar';
    await loadSeatHero(heroId);
  }

  function reset() {
    laneIndex = 1; laneX = lanes[1]; hopY = 0; hopVel = 0; tilt = 0;
    distance = 0; speed = profile.speed; slowT = 0; shakeT = 0; laneCooldown = 0;
    monsterState = 'idle'; monsterT = 0; monsterHit = false; nextMonster = 4.5;
    score = 0; finished = false; docked = false; splashT = 0; strokePhase = 0; rowPhase = 0;
    monster.sp.visible = false; warnWhirl.sp.visible = false; warnBubbles.sp.visible = false;
    chaser.sp.visible = false; splash.sp.visible = false;
    compo.mesh.visible = !newBoat && usesRowingFrames() && !use3D();
    boat.mesh.visible = !newBoat && !usesRowingFrames();
    if (boat3dRoot) boat3dRoot.visible = !newBoat && use3D();
    if (newBoat) {
      newBoat.outer.visible = true;
      newBoat.outer.position.set(lanes[1], 0, 0.4);
      newBoat.outer.rotation.set(0, 0, 0);
      newBoat.mixer.stopAllAction();
      for (const [name, action] of Object.entries(newBoat.actions)) {
        if (name !== 'Row') action.stop();
      }
      const row = newBoat.actions.Row;
      if (row) {
        row.reset();
        row.setLoop(T.LoopRepeat, Infinity);
        row.timeScale = rowTimeScaleFor(row);
        row.play();
        row.time = 0;
      }
      newBoat.mixer.update(0);
      const heroInst = newBoat.hero || seatHero.inst;
      if (heroInst) {
        heroInst.mixer.stopAllAction();
        for (const [name, action] of Object.entries(heroInst.actions)) {
          if (name !== 'Row') action.stop();
        }
        const heroRow = heroInst.actions.Row;
        if (heroRow) {
          heroRow.reset();
          heroRow.setLoop(T.LoopRepeat, Infinity);
          heroRow.timeScale = rowTimeScaleFor(heroRow);
          heroRow.play();
          heroRow.time = 0;
        }
        heroInst.mixer.update(0);
      }
    }
    bladeL.sp.visible = false; bladeR.sp.visible = false;
    swirlL.sp.visible = false; swirlR.sp.visible = false;
    ringL.visible = false; ringR.visible = false;
    for (let i = 0; i < coinMeshes.length; i++) coinMeshes[i].visible = true;
    for (const r of riverRocks) r.hit = false;
    playerPos.set(0, 0, 0);
  }

  function stepBoat(dt, input, time) {
    if (finished || dt <= 0) return { distance, score, hitMonster: false, hitRock: false, docked, finished, stroke: 0 };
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

    // Rowing cadence scales with boat speed; each stroke pull surges the hull.
    strokePhase += dt * Math.max(2.5, profile.speed * 0.72);
    rowPhase += dt * Math.max(3, profile.speed * 0.62);
    const stroke = Math.sin(strokePhase);
    const pull = Math.max(0, stroke);
    // Continuous wave motion + a small surge/rock on every stroke pull.
    const waveBob = Math.sin(time * 2.4) * 0.055 + Math.sin(time * 4.1 + laneX * 0.4) * 0.028;
    const waveRoll = Math.sin(time * 1.9 + laneX * 0.3) * 0.055 + Math.sin(time * 3.3) * 0.02;
    const bob = waveBob + pull * 0.03;
    const lean = waveRoll + tilt * 0.2 - stroke * 0.075;
    speed = profile.speed * (slowT > 0 ? 0.55 : 1);
    if (distance < 710) distance += (speed + pull * 0.6) * dt;
    if (distance >= 710) { distance = 710; docked = true; }
    playerPos.set(laneX, hopY, -distance);
    const shakeX = shakeT > 0 ? Math.sin(time * 45) * 0.12 : 0;

    const useRows = usesRowingFrames();
    const is3D = use3D();
    const nb = useNewBoat();
    compo.mesh.visible = !nb && useRows && !is3D && !docked;
    boat.mesh.visible = !nb && !useRows && !docked;
    if (boat3dRoot) boat3dRoot.visible = !nb && is3D && !docked;
    if (newBoat) newBoat.root.visible = !docked;

    if (nb) {
      // New Boat_Row_Bob.glb: boat Row and hero Row run together, same phase,
      // on an exact 1.6s cycle. The outer Group drives float, hop, lane tilt
      // and heading; the inner boat keeps its own rotation/animations.
      const moving = !docked;
      const rowAction = newBoat.actions.Row;
      const heroInst = seatHero.inst || newBoat.hero;
      const heroRow = heroInst ? heroInst.actions.Row : null;
      if (rowAction) {
        rowAction.paused = !moving;
        rowAction.timeScale = rowTimeScaleFor(rowAction);
      }
      if (heroInst) {
        for (const [name, action] of Object.entries(heroInst.actions)) {
          if (name !== 'Row') action.stop();
        }
        if (heroRow) {
          heroRow.paused = !moving;
          heroRow.timeScale = rowTimeScaleFor(heroRow);
          if (rowAction) {
            const dur = Math.max(1e-4, heroRow.getClip().duration || ROW_CYCLE);
            const boatDur = Math.max(1e-4, rowAction.getClip().duration || ROW_CYCLE);
            const phase = (rowAction.time % boatDur) / boatDur;
            heroRow.time = phase * dur;
          }
        }
      }
      if (moving) {
        newBoat.mixer.update(dt);
        if (heroInst) heroInst.mixer.update(dt);
      }

      // Float/tilt on real 3D waves.
      const bz = -distance + 0.4;
      const bx = laneX + shakeX;
      const wh = waveHeight(bx, bz, time);
      const whFront = waveHeight(bx, bz - 1.2, time);
      const whBack = waveHeight(bx, bz + 1.2, time);
      const whLeft = waveHeight(bx - 0.8, bz, time);
      const whRight = waveHeight(bx + 0.8, bz, time);
      const outerPitch = Math.atan2(whBack - whFront, 2.4) - (hopY > 0 ? hopVel * 0.008 : 0);
      const outerRoll = Math.atan2(whRight - whLeft, 1.6) + tilt * 0.35;
      newBoat.outer.position.set(bx, wh + hopY * 0.9, bz);
      newBoat.outer.rotation.set(outerPitch, 0, outerRoll);

      if (heroInst) heroInst.group.visible = !docked;
      playerPos.set(laneX, hopY, -distance);
    } else if (is3D) {
      // 3D rowboat STL + animated 3D Bakkar GLB seated inside with Bakkar's
      // colours: arms reach forward, then pull back bending elbows toward the
      // chest as the oars sweep through the water; torso leans with the stroke.
      const bz2 = -distance + 0.4;
      const bx2 = laneX + shakeX;
      const wh2 = waveHeight(bx2, bz2, time);
      const pitch2 = Math.atan2(waveHeight(bx2, bz2 + 1.2, time) - waveHeight(bx2, bz2 - 1.2, time), 2.4);
      const roll2 = Math.atan2(waveHeight(bx2 + 0.8, bz2, time) - waveHeight(bx2 - 0.8, bz2, time), 1.6) + tilt * 0.35;
      boat3dRoot.position.set(bx2, wh2 + hopY, bz2);
      boat3dRoot.rotation.set(pitch2, tilt * 0.45, roll2);
      const b = bakkar3d.bones;
      const armReach = -0.95 - stroke * 0.55; // negative = reach forward/out
      const elbow = -0.45 - pull * 1.05;      // bends toward chest on the pull
      for (const side of ['Left', 'Right']) {
        const arm = b['mixamorig:' + side + 'Arm'];
        const fore = b['mixamorig:' + side + 'ForeArm'];
        if (arm) arm.rotation.set(armReach, 0, (side === 'Left' ? -1 : 1) * (0.20 + pull * 0.08));
        if (fore) fore.rotation.set(elbow, 0, 0);
      }
      if (b['mixamorig:Spine']) b['mixamorig:Spine'].rotation.x = -stroke * 0.14;
      if (b['mixamorig:Spine1']) b['mixamorig:Spine1'].rotation.x = -stroke * 0.09;
      bakkar3d.mixer.update(dt);
    } else if (useRows) {
      // Warp rotates both arms + oars around the shoulders in sync with the
      // frame crossfade: hands stay on the handles, blades dip and pull water.
      const f = (strokePhase / (Math.PI * 2)) * 4;
      const i0 = ((Math.floor(f) % 4) + 4) % 4;
      const i1 = (i0 + 1) % 4;
      compo.mat.uniforms.mapA.value = first(rowTex, i0) || first(rowTex, 0);
      compo.mat.uniforms.mapB.value = first(rowTex, i1) || first(rowTex, 0);
      compo.mat.uniforms.blend.value = f - Math.floor(f);
      compo.mat.uniforms.stroke.value = stroke;
      compo.mat.uniforms.pull.value = pull;
      compo.mat.uniforms.lean.value = lean;
      compo.mesh.position.set(laneX + shakeX, 0.05 + COMPO_BOTTOM * COMPO_SCALE + hopY + bob, -distance + 0.4);
    } else {
      // Other heroes: upright vertically-mirrored hull with oars swept by the
      // same warp, drawn over the seated hero so only the upper body shows.
      boat.mat.uniforms.mapA.value = first(boatTex, stroke > 0 ? 0 : 1) || first(boatTex, 0);
      boat.mat.uniforms.mapB.value = first(boatTex, stroke > 0 ? 1 : 0) || first(boatTex, 0);
      boat.mat.uniforms.blend.value = Math.abs(stroke);
      boat.mat.uniforms.stroke.value = stroke;
      boat.mat.uniforms.pull.value = pull;
      boat.mat.uniforms.lean.value = lean;
      boat.mesh.position.set(laneX + shakeX, 0.05 + BOAT_BOTTOM * BOAT_SCALE + hopY + bob, -distance + 0.4);
    }

    // Oar blades dip in (catch), sweep backward through the water (pull) and
    // lift out (recovery): foam splash + swirl + expanding ripple ring follow
    // the blade so the stroke reads clearly on the surface.
    const bladeX = useRows ? 1.05 : 0.95;
    for (const side of [-1, 1]) {
      const foam = side < 0 ? bladeL : bladeR;
      const swirl = side < 0 ? swirlL : swirlR;
      const ring = side < 0 ? ringL : ringR;
      const inWater = !nb && pull > 0.15 && !docked;
      foam.sp.visible = inWater;
      swirl.sp.visible = inWater;
      ring.visible = inWater;
      // Blade sweeps backward (+Z, toward stern) during the pull.
      const bladeZ = -distance + 0.35 + pull * 0.95;
      foam.sp.position.set(laneX + side * (bladeX - pull * 0.12), 0.09 + hopY * 0.25, bladeZ);
      swirl.sp.position.set(laneX + side * bladeX, 0.075, bladeZ + 0.12);
      ring.position.set(laneX + side * bladeX, 0.07, bladeZ + 0.06);
      const s = 0.45 + pull * 0.95;
      foam.sp.scale.set(s, s, 1);
      swirl.sp.scale.set(s * 0.85, s * 0.85, 1);
      ring.scale.setScalar(0.6 + pull * 1.7);
      ring.material.opacity = pull * 0.55;
      foam.mat.map = first(waterTex, pull > 0.6 ? 5 : 1);
      swirl.mat.map = first(waterTex, pull > 0.5 ? 0 : 6);
    }

    wake.sp.position.set(laneX, 0.1, -distance + 1.45);
    wake.sp.scale.set(2.0 + pull * 0.45 + Math.sin(time * 8) * 0.2, 1.3 + pull * 0.25, 1);
    wake.mat.map = first(waterTex, 2 + (Math.floor(time * 8) % 3));
    wakeSwirl.sp.position.set(laneX + Math.sin(time * 2.2) * 0.35, 0.08, -distance + 1.9);
    wakeSwirl.sp.scale.setScalar(0.9 + pull * 0.3);
    wakeSwirl.mat.map = first(waterTex, Math.floor(time * 6) % 2 === 0 ? 0 : 6);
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

    // 3D fish swim around the boat and jump out of the water.
    for (const f of fish3d) {
      f.jumpT += dt;
      const around = time * f.speed * f.dir + f.phase;
      const bx = laneX + Math.cos(around) * f.radius;
      const bz = -distance + Math.sin(around) * f.radius * 0.55 + f.zOff;
      const surface = waveHeight(bx, bz, time);
      let y = surface + f.yOff;
      let pitch = 0;
      if (f.jumpT > 4.5) {
        const p = (f.jumpT - 4.5) / f.jumpDur;
        if (p <= 1) {
          y = surface + Math.sin(p * Math.PI) * 1.4;
          pitch = (0.5 - p) * 1.2;
        } else {
          f.jumpT = -Math.random() * 3;
        }
      }
      f.m.position.set(bx, y, bz);
      f.m.rotation.set(pitch, -around + (f.dir > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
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
      compo.mesh.visible = false;
      boat.mesh.visible = false;
      if (boat3dRoot) boat3dRoot.visible = false;
      bladeL.sp.visible = false; bladeR.sp.visible = false;
      swirlL.sp.visible = false; swirlR.sp.visible = false;
      ringL.visible = false; ringR.visible = false;
      wake.sp.visible = false;
      wakeSwirl.sp.visible = false;
    }

    return { distance, score, hitMonster, hitRock, docked, finished, stroke };
  }

  function updateVisuals(time) {
    clock.t.value = time;
  }

  function dispose() {
    root.removeFromParent();
    fishGroup.traverse((o) => {
      if (o.geometry) o.geometry.dispose?.();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => { for (const k of ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap']) m?.[k]?.dispose?.(); m?.dispose?.(); });
      }
    });
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
    for (const t of textures) t.dispose?.();
    [scene.background, scene.fog] = old;
  }

  reset();
  return {
    root, coins, length, playerPos, stepBoat, updateVisuals, reset, dispose, setDifficulty, setHero,
    usesRowingFrames, use3D,
    // World Y of the boat floor for seating non-row heroes above water.
    heroSeatY: 0.85,
    get score() { return score; },
    get distance() { return distance; },
    get laneIndex() { return laneIndex; },
    get docked() { return docked; },
    get finished() { return finished; },
  };
}
