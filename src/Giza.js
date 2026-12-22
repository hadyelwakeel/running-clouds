import * as T from 'three'
const { sin, cos, PI, abs, min, max } = Math
export const length = 720
export const path = d => 2.1 * sin(d * 0.055) + 1.2 * sin(d * 0.11)
export const sections = ['بوابة الجيزة', 'بين الأهرامات', 'أبو الهول والمعابد', 'معبد الذهب']
export const section = d => sections[Math.min(3, Math.max(0, Math.floor(d / 180)))]
export const platforms = Array.from({ length: 36 }, (_, i) => ({
  start: i ? 20 * i + 0.65 : -11,
  end: i === 35 ? 729 : 20 * i + 19.35,
  x: path(i * 20 + 10), halfWidth: 5.1, height: 0
}))
export const motes = Array.from({ length: 180 }, (_, i) => {
  const d = 4 * (i + 1)
  return { id: i, x: path(d) + 1.35 * sin(d * 0.22), y: d % 20 === 0 ? 1.65 : 0.94, z: -d }
})
export function floorAt(x, d) {
  const p = platforms[Math.max(0, Math.min(35, Math.floor(d / 20)))]
  return d >= p.start && d <= p.end && Math.abs(x - p.x) <= p.halfWidth ? 0 : null
}

export async function createCairo(scene, url = './cairo/') {
  let seed = 77, rand = () => ((seed = seed * 16807 % 2147483647) / 2147483647)
  const root = new T.Group()
  const old = [scene.background, scene.fog]
  const chunks = [], movers = [], mats = new Set(), geos = new Set(), texes = []
  scene.add(root)
  scene.background = new T.Color(0x9fd2ff)
  scene.fog = new T.FogExp2(0xf3d7a8, 0.0068)

  const loader = new T.TextureLoader()
  const loadTex = async (name) => { try { const t = await loader.loadAsync(url + name); t.colorSpace = T.SRGBColorSpace; texes.push(t); return t } catch { return null } }
  const refTex = await loadTex('reference.jpg')

  // Warm sunlight
  const sun = new T.DirectionalLight(0xffe2b0, 1.15); sun.position.set(-40, 70, 20); root.add(sun)
  const amb = new T.AmbientLight(0xfff1d8, 0.72); root.add(amb)
  const hemi = new T.HemisphereLight(0xcfe8ff, 0xd8b06a, 0.45); root.add(hemi)

  function add(parent, g, m, x=0,y=0,z=0){ const o=new T.Mesh(g,m); o.position.set(x,y,z); parent.add(o); mats.add(m); geos.add(g); return o }
  function mark(o){ if(o.geometry) geos.add(o.geometry); if(o.material){ if(Array.isArray(o.material)) o.material.forEach(m=>mats.add(m)); else mats.add(o.material);} }

  // Sky dome (golden hour)
  const sky = add(root, new T.SphereGeometry(420, 32, 16), new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false,
    uniforms:{ sunDir:{value:new T.Vector3(-0.5,0.28,-1).normalize()} },
    vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`uniform vec3 sunDir; varying vec3 v; void main(){
      vec3 n=normalize(v); float h=max(0.,n.y); float s=max(dot(n,sunDir),0.);
      vec3 top=vec3(0.34,0.67,0.98); vec3 mid=vec3(0.78,0.88,0.98); vec3 hor=vec3(1.0,0.84,0.62);
      vec3 c=mix(hor, mix(mid,top,smoothstep(0.15,0.75,h)), smoothstep(0.0,0.35,h));
      c += vec3(1.0,0.78,0.45)*pow(s,140.0)*2.2;
      c += vec3(1.0,0.62,0.35)*pow(s,10.0)*0.25;
      gl_FragColor=vec4(c,1.0);
      #include <colorspace_fragment>
    }`
  }))

  // Distant dunes / sand sea
  const sandSea = add(root, new T.PlaneGeometry(520, 1400, 1, 1), new T.ShaderMaterial({
    uniforms:{ fogC:{value:new T.Color(0xf3d7a8)}, fogD:{value:0.0068} },
    vertexShader:`varying vec3 wp; void main(){ vec4 w=modelMatrix*vec4(position,1.); wp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader:`varying vec3 wp; uniform vec3 fogC; uniform float fogD; void main(){
      float d=distance(cameraPosition,wp);
      float bands = sin(wp.z*0.035 + sin(wp.x*0.02)*1.8)*0.5 + sin(wp.x*0.06 + wp.z*0.01)*0.5;
      float rip = sin(wp.x*1.7 + wp.z*0.22) * sin(wp.z*0.8)*0.04;
      vec3 sandA=vec3(0.93,0.78,0.52); vec3 sandB=vec3(0.78,0.60,0.36); vec3 sandC=vec3(0.98,0.87,0.66);
      vec3 c=mix(sandB,sandA,smoothstep(-1.0,1.0,bands));
      c=mix(c,sandC,smoothstep(0.6,1.0,bands)*0.35);
      c+=rip;
      float fog=1.0-exp(-d*fogD*0.65);
      c=mix(c,fogC,fog);
      gl_FragColor=vec4(c,1.0);
      #include <colorspace_fragment>
    }`
  }), 0, -1.65, -360); sandSea.rotation.x = -PI/2

  // Nile strip (selected section)
  const nile = add(root, new T.PlaneGeometry(34, 220, 1, 1), new T.MeshStandardMaterial({ color:0x4fa7c8, roughness:0.18, metalness:0.05, transparent:true, opacity:0.92 }), 56, -1.1, -330)
  nile.rotation.x = -PI/2
  const nile2 = add(root, new T.PlaneGeometry(26, 170, 1, 1), new T.MeshStandardMaterial({ color:0x5ab6d2, roughness:0.2, metalness:0.05, transparent:true, opacity:0.9 }), -58, -1.1, -560)
  nile2.rotation.x = -PI/2

  const lit = new T.MeshStandardMaterial({ vertexColors:true, roughness:0.92, metalness:0.03, side:T.FrontSide })
  const litDouble = new T.MeshStandardMaterial({ vertexColors:true, roughness:0.9, metalness:0.03, side:T.DoubleSide })
  mats.add(lit); mats.add(litDouble)
  const box = new T.BoxGeometry(), cyl = new T.CylinderGeometry(1,1,1,8), cone = new T.ConeGeometry(1,1,4), sph = new T.SphereGeometry(1,10,8), dode = new T.DodecahedronGeometry(1,0), plane = new T.PlaneGeometry(1,1)
  ;[box,cyl,cone,sph,dode,plane].forEach(g=>geos.add(g))
  let batches, group
  const dummy = new T.Object3D(); const col = new T.Color()
  function put(g,c,x,y,z,sx,sy,sz,ry=0,rx=0,rz=0){ dummy.position.set(x,y,z); dummy.rotation.set(rx,ry,rz); dummy.scale.set(sx,sy,sz); dummy.updateMatrix(); if(!batches.has(g)) batches.set(g,[]); batches.get(g).push([dummy.matrix.clone(),c]) }
  function flush(double=false){ for(const [g,items] of batches){ if(!g.attributes.color){ const n=g.attributes.normal; const arr=[]; for(let i=0;i<n.count;i++){ const k=.62+.28*n.getY(i)+.1*n.getZ(i)-.12*n.getX(i); arr.push(k+.06,k+.02, k-0.02) } g.setAttribute('color', new T.Float32BufferAttribute(arr,3)) } const m = new T.InstancedMesh(g, double?litDouble:lit, items.length); m.receiveShadow=false; m.castShadow=false; group.add(m); items.forEach(([mat,c],i)=>{ m.setMatrixAt(i,mat); col.set(c); m.setColorAt(i,col) }); m.instanceMatrix.needsUpdate=true; if(m.instanceColor) m.instanceColor.needsUpdate=true; m.computeBoundingSphere(); geos.add(g); } batches.clear() }

  function palm(x,y,z,h=4.5){ put(cyl,0x7a5635,x,y+h/2,z,0.16,h,0.16,0,0,0.06); for(let i=0;i<10;i++){ const a=i*0.628; put(box,0x5f8f3a, x+cos(a)*h*0.28, y+h-0.1+sin(i)*0.05, z+sin(a)*h*0.28, h*0.75,0.06,0.22, a,-0.55,0) } put(sph,0x7a5a2a,x,y+h*0.96,z,0.22,0.22,0.22) }
  function pyramid(x,y,z,size,h,c=0xd8b06b){ for(let i=0;i<7;i++){ const t=i/7; const w=size*(1-t); put(box,c, x, y+t*h + h/14, z, w, h/7.2, w, PI/4) } put(box,0xe9c985,x,y+h*0.96,z,size*0.08,h*0.12,size*0.08,PI/4) }
  function sphinx(x,y,z,s=1){ put(box,0xd2a864,x,y+1.1*s,z,6.4*s,2.0*s,2.1*s); put(box,0xd8b26e,x-2.2*s,y+2.6*s,z,1.8*s,2.2*s,1.9*s); put(box,0xd8b26e,x-2.2*s,y+3.9*s,z,1.4*s,1.2*s,1.5*s); put(box,0xc99658,x+2.9*s,y+0.6*s,z,1.3*s,0.9*s,1.8*s); put(box,0xc99658,x+2.9*s,y+0.6*s,z-0.8*s,1.3*s,0.9*s,0.5*s); put(box,0xc99658,x+2.9*s,y+0.6*s,z+0.8*s,1.3*s,0.9*s,0.5*s) }
  function obelisk(x,y,z,h=7){ put(box,0xc79a68,x,y+h/2,z,0.55,h,0.55); put(cone,0xe6c36a,x,y+h+0.45,z,0.48,0.9,0.48,PI/4); put(box,0xb98a5a,x,y+0.25,z,1.2,0.5,1.2) }
  function column(x,y,z,h=4){ put(cyl,0xe4cfad,x,y+h/2,z,0.32,h,0.32); put(cyl,0xead9bf,x,y+0.15,z,0.46,0.3,0.46); put(cyl,0xead9bf,x,y+h-0.15,z,0.46,0.3,0.46) }
  function statue(x,y,z){ put(box,0xcfae83,x,y+0.7,z,0.8,1.4,0.8); put(box,0xd9bc93,x,y+1.8,z,0.55,1.0,0.55); put(sph,0xe2caa8,x,y+2.55,z,0.35,0.42,0.35) }
  function ruinWall(x,y,z,w,h,d,ry=0){ put(box,0xcaa77a,x,y+h/2,z,w,h,d,ry); for(let i=0;i<6;i++) put(box,0xb89367,x+(rand()-.5)*w*0.8,y+rand()*h,z+(rand()-.5)*d*0.8,0.5+rand()*0.6,0.2+rand()*0.4,0.5+rand()*0.6,ry) }
  function templeGate(x,y,z,glow=false){ put(box,0xd8bf93,x-3.2,y+2.8,z,1.2,5.6,2.2); put(box,0xd8bf93,x+3.2,y+2.8,z,1.2,5.6,2.2); put(box,0xd8bf93,x,y+5.8,z,8.2,1.2,2.4); put(box,0xc9ad82,x,y+0.3,z,9.5,0.6,3.2); if(glow){ const gm=new T.MeshBasicMaterial({color:0xffd36a,transparent:true,opacity:0.85}); const g=new T.Mesh(new T.PlaneGeometry(4.8,4.8),gm); g.position.set(x,y+2.6,z+0.2); root.add(g); mats.add(gm); geos.add(g.geometry); } }
  function village(x,y,z,side=1){ for(let i=0;i<3;i++){ const ox=i*3.2; put(box,0xd7b98f,x+ox*side,y+0.8,z+i*1.2,2.4,1.6,2.2,side*0.1); put(box,0xb9875a,x+ox*side,y+1.7,z+i*1.2,2.6,0.25,2.4,side*0.1); } palm(x-2*side,y,z-1,4.2); palm(x+7*side,y,z+2,3.8) }

  // Moving: birds
  function makeBirds(){
    const g=new T.Group(); root.add(g); const m=new T.MeshBasicMaterial({color:0x2b2b2b,side:T.DoubleSide});
    const geo=new T.PlaneGeometry(0.8,0.18); mats.add(m); geos.add(geo);
    for(let i=0;i<18;i++){ const b=new T.Mesh(geo,m); b.position.set((rand()-0.5)*40, 18+rand()*10, -rand()*700); b.userData={p:b.position.clone(), ph:rand()*6, sp:0.6+rand()*0.6, r:8+rand()*10}; g.add(b); movers.push({type:'bird',o:b}); }
  }
  makeBirds();

  // Camels
  function camel(x,y,z,dir=1){
    const g=new T.Group(); g.position.set(x,y,z); g.scale.setScalar(1.0); g.rotation.y = dir>0?0:PI;
    const m=new T.MeshStandardMaterial({color:0xc79a62,roughness:0.95}); const dk=new T.MeshStandardMaterial({color:0x8a623f,roughness:0.95}); mats.add(m); mats.add(dk);
    const body=new T.Mesh(new T.BoxGeometry(2.2,0.9,0.8),m); body.position.y=1.3; g.add(body); geos.add(body.geometry);
    const hump=new T.Mesh(new T.SphereGeometry(0.45,8,8),m); hump.position.set(0,1.85,0); g.add(hump); geos.add(hump.geometry);
    const neck=new T.Mesh(new T.BoxGeometry(0.35,0.9,0.35),m); neck.position.set(0.9,1.95,0); neck.rotation.z=-0.5; g.add(neck); geos.add(neck.geometry);
    const head=new T.Mesh(new T.BoxGeometry(0.55,0.28,0.32),m); head.position.set(1.35,2.35,0); g.add(head); geos.add(head.geometry);
    const legs=[]; const pos=[[0.8,0.7,0.28],[0.8,0.7,-0.28],[-0.8,0.7,0.28],[-0.8,0.7,-0.28]];
    for(const p of pos){ const leg=new T.Mesh(new T.BoxGeometry(0.18,1.0,0.18),dk); leg.position.set(p[0],p[1],p[2]); g.add(leg); geos.add(leg.geometry); legs.push(leg); }
    root.add(g); movers.push({type:'camel',o:g,legs,ph:rand()*Math.PI*2,dir,baseX:x,baseZ:z});
  }

  // Boats on Nile
  function boat(x,y,z){
    const g=new T.Group(); g.position.set(x,y,z);
    const wood=new T.MeshStandardMaterial({color:0x8a5a34,roughness:0.9}); const sail=new T.MeshStandardMaterial({color:0xf6ecd8,roughness:0.8,side:T.DoubleSide}); mats.add(wood); mats.add(sail);
    const hull=new T.Mesh(new T.BoxGeometry(3.2,0.35,1.1),wood); hull.position.y=0.1; g.add(hull); geos.add(hull.geometry);
    const mast=new T.Mesh(new T.CylinderGeometry(0.06,0.06,2.8,6),wood); mast.position.set(0,1.45,0); g.add(mast); geos.add(mast.geometry);
    const s=new T.Mesh(new T.PlaneGeometry(2.0,2.0),sail); s.position.set(0.8,1.7,0); s.rotation.y=PI/2; g.add(s); geos.add(s.geometry);
    root.add(g); movers.push({type:'boat',o:g,baseZ:z,baseX:x,ph:rand()*6});
  }
  boat(54,-0.85,-280); boat(60,-0.85,-350); boat(50,-0.85,-420);
  boat(-56,-0.85,-510); boat(-62,-0.85,-590);

  // Distant reference billboard (kept subtle, as extra art panel)
  if (refTex) {
    const refMat = new T.MeshBasicMaterial({ map: refTex, transparent: true, opacity: 0.95, toneMapped: false })
    mats.add(refMat)
    const refPlane = new T.PlaneGeometry(1, 1); geos.add(refPlane)
    const ref = new T.Mesh(refPlane, refMat); ref.position.set(path(700)+26, 12, -735); ref.scale.set(28, 18, 1); ref.rotation.y = -0.18; root.add(ref)
  }

  // Monster sprites (from giza-monsters assets)
  const loadFrames = async (folder, prefix, count = 16) => {
    const out = [];
    const bases = [url + 'monsters/' + folder + '/', url.replace(/cairo\/?$/, 'giza/') + 'monsters/' + folder + '/'];
    for (let i = 1; i <= count; i++) {
      const name = prefix + '_' + String(i).padStart(2, '0') + '.png';
      let loaded = null;
      for (const base of bases) {
        try { loaded = await loader.loadAsync(base + name); break; } catch {}
      }
      if (loaded) { loaded.colorSpace = T.SRGBColorSpace; texes.push(loaded); out.push(loaded); }
    }
    return out;
  };
  const mummyFrames = await loadFrames('mummy','mummy',16);
  const priestFrames = await loadFrames('priest','priest',16);

  function makeSprite(frames, scale=2.6){
    const mat = new T.SpriteMaterial({ map: frames[0] || null, transparent:true });
    mats.add(mat);
    const sp = new T.Sprite(mat);
    sp.scale.set(scale, scale, 1);
    sp.position.y = scale*0.45;
    const g = new T.Group(); g.add(sp);
    return { group:g, sprite:sp, mat, frames };
  }

  // Mummy hazards (visible)
  const hazards = [];
  function guardian(x,y,z){
    const s = makeSprite(mummyFrames, 2.8);
    s.group.position.set(x,y,z);
    root.add(s.group);
    const h={mesh:s.group, sprite:s.sprite, frames:s.frames, frame:0, frameT:0, baseX:x, baseZ:z, amp:2.0+rand()*1.0, speed:0.8+rand()*0.5, phase:rand()*Math.PI*2, current:new T.Vector3(x,1.1,z), kind:'mummy'};
    hazards.push(h); movers.push({type:'guardian',h});
  }
  for(let i=4;i<platforms.length-2;i+=4){
    const p=platforms[i]; const zc=-(p.start+p.end)/2;
    guardian(p.x,0,zc);
  }

  // Final boss priest (end of Giza) + beam projectiles
  const beams = [];
  const bossDist = 680;
  const boss = { mesh:null, sprite:null, frames:priestFrames, frame:0, frameT:0, x:path(bossDist), z:-bossDist, fireT:0, active:true, current:new T.Vector3(path(bossDist),1.3,-bossDist) };
  {
    const s = makeSprite(priestFrames, 3.8);
    s.group.position.set(boss.x,0,boss.z);
    root.add(s.group);
    boss.mesh = s.group; boss.sprite = s.sprite; boss.frames = s.frames;
    movers.push({type:'boss',b:boss});
  }
  function spawnBeam(targetX,targetZ){
    const geo = new T.SphereGeometry(0.22, 10, 10);
    const mat = new T.MeshBasicMaterial({ color: 0xffe06a, transparent:true, opacity:0.95 });
    geos.add(geo); mats.add(mat);
    const m = new T.Mesh(geo, mat); m.position.set(boss.x, 1.2, boss.z+1.2);
    root.add(m);
    const dx = targetX - m.position.x; const dz = targetZ - m.position.z; const len = Math.hypot(dx,dz)||1;
    beams.push({ mesh:m, vx:(dx/len)*10, vz:(dz/len)*10, life:2.2 });
  }

  // Main path and environment chunks
  for(let j=0;j<18;j++){
    group = new T.Group(); root.add(group); chunks.push(group); batches = new Map()
    const d0 = 40*j
    // path platforms
    for(let p of platforms.slice(2*j, 2*j+2)){
      const z = -(p.end+p.start)/2, l=p.end-p.start, x=p.x
      // sandstone road base
      put(box,0xcaa06a,x,-0.86,z,10.4,1.52,l)
      // top paving
      put(box,0xe2c28d,x,-0.1,z,10.2,0.2,l)
      // edge stones
      for(let sgn of [-1,1]){ put(box,0xb98a5f,x+sgn*5.0,-0.05,z,0.35,0.28,l); put(box,0xf0d8aa,x+sgn*4.75,0.02,z,0.12,0.04,l) }
      // paving blocks & cracks
      for(let i=0;i<28;i++){
        const zz=z+(rand()-0.5)*l*0.92, xx=x+(rand()-0.5)*8.6
        put(box, i%2?0xdab985:0xe8cca0, xx, 0.012, zz, 0.8+rand()*1.2, 0.01, 0.6+rand()*0.9, rand()*0.2)
      }
      for(let i=0;i<10;i++){
        const zz=z+(rand()-0.5)*l, xx=x+(rand()-0.5)*8
        put(box,0xb8946a,xx,0.016,zz,0.15+rand()*0.3,0.008,1.2+rand()*2.2,rand()*0.8)
      }
      // side rails / markers
      for(let sgn of [-1,1]) for(let i=0;i<4;i++){ const zz=z-l/2 + (i+0.5)*(l/4); put(box,0xd7bd90,x+sgn*4.9,0.35,zz,0.25,0.7,0.25); }
    }

    // section-specific environment
    for(let sgn of [-1,1]){
      const near = j<5 ? 1 : j<9 ? 0 : j<14 ? -1 : 0
      const sideX = sgn*(sgn===near?20:44)
      const z = -d0-24
      // dunes
      for(let i=0;i<12;i++) put(dode, 0xd8b57a + (i%3)*0x020202, sideX+sgn*rand()*10, -1.2, z+rand()*40-20, 4+rand()*3.5, 1.1+rand()*2.6, 5.5+rand()*3.5, rand()*0.5)

      if (j < 5) {
        // 0-180m: village, palms, distant pyramids
        if (sgn===near) {
          village(sideX, -0.1, z, sgn)
          for(let i=0;i<4;i++) palm(sideX - sgn*(2+i*2.5), -0.1, z-10+i*7, 4.2+rand()*1.5)
          if (j%2===0) ruinWall(sideX+sgn*6, -0.1, z+5, 5, 1.6, 1.2, sgn*0.2)
        } else {
          for(let i=0;i<5;i++) palm(sideX - sgn*i*3, -0.1, z-12+i*8, 4.5+rand()*2)
        }
        if (j===1 && sgn===-1) pyramid(sideX-25, -1.4, z-30, 18, 11, 0xd9b06a)
        if (j===3 && sgn===1) pyramid(sideX+20, -1.4, z-20, 16, 10, 0xd6ad67)
        if (j%2===0 && sgn===near) camel(sideX - sgn*4, -0.1, z, sgn)
      } else if (j < 9) {
        // 180-360m: between massive pyramids and ruins
        if (j===5 && sgn===-1) pyramid(sideX-10, -1.4, z-10, 34, 22, 0xd2a95f)
        if (j===6 && sgn===1) pyramid(sideX+10, -1.4, z-5, 30, 19, 0xdab46f)
        if (j===7 && sgn===-1) pyramid(sideX-18, -1.4, z+5, 24, 15, 0xcfa45d)
        if (sgn===near) {
          ruinWall(sideX, -0.1, z, 7, 2.2, 1.4, sgn*0.3)
          obelisk(sideX+sgn*4, -0.1, z+8, 7)
          for(let i=0;i<3;i++) palm(sideX-sgn*i*2.5, -0.1, z-8+i*7, 4.6+rand()*1.8)
        } else {
          for(let i=0;i<2;i++) ruinWall(sideX+sgn*i*6, -0.1, z+i*10-8, 5, 1.4+rand()*1.2, 1.2, rand()*0.4)
        }
        if (j%2===1 && sgn===near) camel(sideX - sgn*5, -0.1, z+6, -sgn)
      } else if (j < 14) {
        // 360-540m: sphinx, obelisks, statues
        if (j===10 && sgn===-1) sphinx(sideX-2, -0.1, z, 1.4)
        if (sgn===near) {
          obelisk(sideX+sgn*2, -0.1, z-6, 8)
          statue(sideX+sgn*5, -0.1, z+6)
          column(sideX-sgn*3, -0.1, z-2, 4.2)
          column(sideX-sgn*5.5, -0.1, z-2, 4.2)
          column(sideX-sgn*8, -0.1, z-2, 4.2)
          put(box,0xdcc9a3, sideX-sgn*5.5, 4.25, z-2, 6.2, 0.35, 1.4) // lintel
          for(let i=0;i<3;i++) palm(sideX-sgn*(8+i*2.2), -0.1, z+10-i*6, 4.8+rand()*1.4)
        } else {
          if (j%2===0) pyramid(sideX+sgn*12, -1.4, z-10, 18, 12, 0xd6ad67)
          ruinWall(sideX, -0.1, z, 6, 1.8, 1.2, sgn*0.2)
        }
        if (j===12 && sgn===1) camel(sideX-sgn*5,-0.1,z+2, sgn)
      } else {
        // 540-720m: monumental temple / golden finish
        if (sgn===near) {
          column(sideX-sgn*2, -0.1, z-8, 4.8)
          column(sideX-sgn*4.5, -0.1, z-8, 4.8)
          column(sideX-sgn*7, -0.1, z-8, 4.8)
          column(sideX-sgn*9.5, -0.1, z-8, 4.8)
          put(box,0xdcc9a3, sideX-sgn*5.8, 4.8, z-8, 9.0, 0.4, 1.6)
          statue(sideX+sgn*5, -0.1, z+4)
          obelisk(sideX+sgn*3, -0.1, z-12, 8.5)
          if (j===16) templeGate(sideX+sgn*10, -0.1, z+10, false)
        } else {
          for(let i=0;i<3;i++) palm(sideX-sgn*i*3, -0.1, z-8+i*8, 4.8+rand()*1.5)
          ruinWall(sideX, -0.1, z+5, 7, 2.4, 1.6, sgn*0.15)
        }
        if (j===15 && sgn===-1) pyramid(sideX-20, -1.4, z-20, 26, 17, 0xd0a55e)
      }
    }

    flush()
  }

  // Finish temple with glowing golden entrance
  group = new T.Group(); root.add(group); batches = new Map()
  templeGate(path(718), 0, -726, true)
  pyramid(path(718)-22, -1.4, -760, 42, 28, 0xd2aa63)
  pyramid(path(718)+18, -1.4, -785, 30, 20, 0xcfa45d)
  pyramid(path(718)+40, -1.4, -752, 18, 12, 0xdab46f)
  for(let i=-3;i<=3;i++) { column(path(718)+i*2.2, 0, -706, 5.2) }
  put(box,0xdcc9a3, path(718), 5.2, -706, 16, 0.5, 1.8)
  flush()

  function update(distance, time, dt=0.016, player){
    sky.position.z = -distance
    for(const m of movers){
      if(m.type==='bird'){ const d=m.o.userData; const t=time*d.sp + d.ph; m.o.position.x = d.p.x + cos(t)*d.r; m.o.position.z = d.p.z + sin(t*0.7)*d.r*0.4; m.o.position.y = d.p.y + sin(t*1.5)*0.8; m.o.rotation.y = -t*0.7; m.o.rotation.z = sin(t*6)*0.25; }
      else if(m.type==='camel'){ const t=time*1.2 + m.ph; m.o.position.x = m.baseX + sin(t*0.25)*1.2; m.o.position.z = m.baseZ + ((time*6)%40 - 20); m.o.position.y = -0.1 + abs(sin(t))*0.03; m.legs.forEach((leg,i)=>{ leg.rotation.x = sin(t*2 + i*1.57)*0.35; }); }
      else if(m.type==='boat'){ const t=time*0.4 + m.ph; m.o.position.z = m.baseZ + sin(t)*8; m.o.position.x = m.baseX + sin(t*0.7)*1.2; m.o.rotation.z = sin(t*1.2)*0.03; m.o.rotation.x = sin(t*0.8)*0.02; }
      else if(m.type==='guardian'){ const h=m.h; const t=time*h.speed + h.phase; h.mesh.position.x = h.baseX + sin(t)*h.amp; h.mesh.position.y = abs(sin(t*2))*0.08; h.mesh.rotation.y = sin(t) > 0 ? 0 : Math.PI; h.current.set(h.mesh.position.x, 1.1, h.baseZ); h.frameT += dt; if(h.frames && h.frames.length && h.frameT>0.09){ h.frameT=0; h.frame=(h.frame+1)%h.frames.length; h.sprite.material.map=h.frames[h.frame]; h.sprite.material.needsUpdate=true; } }
      else if(m.type==='boss'){
        const b=m.b; b.frameT += dt; if(b.frames && b.frames.length && b.frameT>0.1){ b.frameT=0; b.frame=(b.frame+1)%b.frames.length; b.sprite.material.map=b.frames[b.frame]; b.sprite.material.needsUpdate=true; }
        b.current.set(b.mesh.position.x, 1.3, b.mesh.position.z);
        b.fireT -= dt;
        if (player && b.active && distance > 620 && b.fireT <= 0) {
          spawnBeam(player.x || 0, player.z || -distance);
          b.fireT = 1.2;
        }
      }
    }
    for (let i=beams.length-1;i>=0;i--){
      const b=beams[i]; b.life -= dt; b.mesh.position.x += b.vx*dt; b.mesh.position.z += b.vz*dt; b.mesh.position.y = 1.1 + Math.sin(time*8+i)*0.05;
      if (b.life <= 0 || Math.abs(b.mesh.position.z + distance) > 120) { root.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); beams.splice(i,1); }
    }
    // dust/haze handled by fog; no heavy particles
    for(let j=0;j<chunks.length;j++) chunks[j].visible = j*40 < distance+160 && j*40 > distance-70
  }
  update(0,0)
  return { root, update, hazards, beams, boss, dispose(){ root.removeFromParent(); root.traverse(o=>{ if(o.isInstancedMesh) o.dispose(); }); for(const m of mats) m.dispose?.(); for(const g of geos) g.dispose?.(); for(const t of texes) t.dispose?.(); [scene.background,scene.fog]=old } }
}

const key = 'runningClouds.chapter3.cairo'
let sessionOpen = false
export function onCairoVictory(){ sessionOpen = true; try { localStorage.setItem(key,'1') } catch {} }
export function isCairoUnlocked(){ try { return sessionOpen || localStorage.getItem(key)==='1' } catch { return sessionOpen } }
export function newCairoRun(){
  const collected = new Set()
  return {
    collect(id){ if(!Number.isInteger(id)||id<0||id>=motes.length||collected.has(id)) return false; collected.add(id); return true },
    get score(){ return collected.size },
    has(id){ return collected.has(id) },
    finished(x,d){ return d >= length && floorAt(x,d) !== null }
  }
}
