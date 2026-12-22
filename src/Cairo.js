import * as T from 'three'
const { sin, cos, PI } = Math
export const length = 720
export const path = d => 2.1 * sin(d * 0.055) + 1.2 * sin(d * 0.11)
export const sections = ['بوابة الهرم', 'طريق أبو الهول', 'هضبة الجيزة', 'قمة الأفق']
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
  const chunks = [], moving = [], materials = new Set(), geos = new Set()
  scene.add(root)
  scene.background = new T.Color(0xffd7a1)
  scene.fog = new T.FogExp2(0xffdcae, 0.0085)

  // Reference landmark (Pinterest reference) used as a visible in-map backdrop.
  const loader = new T.TextureLoader()
  let refTex = null
  try { refTex = await loader.loadAsync(url + 'reference.jpg'); refTex.colorSpace = T.SRGBColorSpace } catch (e) { console.warn('Cairo reference image failed to load', e) }

  function add(parent, g, m, x = 0, y = 0, z = 0) {
    const o = new T.Mesh(g, m); o.position.set(x, y, z); parent.add(o); materials.add(m); geos.add(g); return o
  }
  const sky = add(root, new T.SphereGeometry(340, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 v;void main(){vec3 n=normalize(v);float h=max(0.,n.y);float s=distance(n,normalize(vec3(.45,.23,-1.)));
    vec3 c=mix(vec3(1.,.78,.52),vec3(.2,.56,.92),smoothstep(-.05,.55,h));c+=vec3(1.,.72,.35)*(.35/(.08+s*4.)+1.-smoothstep(.03,.05,s));
    c=mix(c,vec3(.98,.84,.62),pow(1.-h,2.2)*.35);gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    }`
  }))
  const clock = { value: 0 }
  const sandSea = add(root, new T.PlaneGeometry(420, 1200), new T.ShaderMaterial({
    uniforms: { t: clock },
    vertexShader: `varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader: `varying vec3 p;uniform float t;void main(){float d=distance(cameraPosition,p);vec2 u=p.xz;
    float rip=sin(u.y*.35+sin(u.x*.18))*0.5+sin(u.x*.27-u.y*.22)*0.5;float dune=.5+.5*sin(u.x*.08+u.y*.03);
    vec3 c=mix(vec3(.90,.72,.42),vec3(.76,.56,.30),smoothstep(-.8,.8,rip)*.35+dune*.35);c=mix(c,vec3(1.,.86,.62),smoothstep(30.,140.,d));
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`
  }), 0, -1.55, -360); sandSea.rotation.x = -PI / 2

  const lit = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  const cube = new T.BoxGeometry(), stone = new T.DodecahedronGeometry(1), pole = new T.CylinderGeometry(.74, 1, 1, 9)
  const dome = new T.SphereGeometry(1, 12, 6, 0, PI * 2, 0, PI / 2)
  const greens = [0x4f8a3a, 0x6aa34a, 0x8ba84a, 0x3e7a45], rocks = [0xc89a67, 0xd7b07a, 0xb88757, 0xe2c08a]
  let batches, group
  const dummy = new T.Object3D()
  function shape(g, c, x, y, z, w, h, b, ry = 0, rz = 0, rx = 0) {
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(w, h, b); dummy.updateMatrix()
    if (!batches.has(g)) batches.set(g, [])
    batches.get(g).push([dummy.matrix.clone(), c])
  }
  function flush() {
    for (const [g, items] of batches) {
      if (!g.attributes.color) {
        const n = g.attributes.normal, cols = []
        for (let i = 0; i < n.count; i++) { let k = .52 + .34 * n.getY(i) + .12 * n.getZ(i) - .16 * n.getX(i); cols.push(k + .20, k + .14, k + .08) }
        g.setAttribute('color', new T.Float32BufferAttribute(cols, 3))
      }
      let o = new T.InstancedMesh(g, lit, items.length); group.add(o); geos.add(g); materials.add(lit)
      items.forEach(([mat, c], i) => { o.setMatrixAt(i, mat); o.setColorAt(i, new T.Color(c)) }); o.computeBoundingSphere()
    }
  }
  function tri(v) { let g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return g }
  const leaf = tri([0,0,0,.52,.35,-.085,.52,.45,0,0,0,0,.52,.45,0,.52,.35,.085,.52,.35,-.085,1,.04,0,.52,.45,0,.52,.45,0,1,.04,0,.52,.35,.085])
  const fr = []
  for (let i = 1; i <= 12; i++) { const a = i / 13, y = .38 * sin(PI * a), w = .19 * (1 - a * .7); for (let sign of [-1, 1]) fr.push(a, y, 0, a + .08, .38 * sin(PI * (a + .08)), 0, a + .14, y - .19, w * sign) }
  const fringe = tri(fr)

  function palm(x, y, z, h) {
    shape(pole, 0x8a5a34, x, y + h / 2, z, .168, h, .168, 0, .07)
    for (let i = 0; i < 13; i++) { const a = i * 2.4, k = (i % 5 - 2) * .25; for (let g of [leaf, fringe]) shape(g, greens[i % 4], x - h * .035, y + h, z, h * .56, h * .49, h * .58, a, k) }
  }
  function pyramid(x, y, z, s, h, c = 0xd9b46a) {
    for (let i = 0; i < 6; i++) {
      const t = i / 6, w = s * (1 - t), yy = y + t * h + h / 12
      shape(cube, c, x, yy, z, w, h / 6.2, w, PI / 4, 0, 0)
    }
    shape(cube, 0xe8c989, x, y + h * 0.92, z, s * 0.12, h * 0.18, s * 0.12, PI / 4)
  }
  function sphinx(x, y, z, s = 1) {
    shape(cube, 0xd2a864, x, y + 1.2 * s, z, 6.5 * s, 2.2 * s, 2.2 * s)
    shape(cube, 0xd8b26e, x - 2.2 * s, y + 2.8 * s, z, 2.0 * s, 2.6 * s, 2.0 * s)
    shape(cube, 0xd8b26e, x - 2.2 * s, y + 4.2 * s, z, 1.4 * s, 1.4 * s, 1.6 * s)
    shape(cube, 0xc99658, x + 2.8 * s, y + 0.7 * s, z, 1.4 * s, 1.0 * s, 2.0 * s)
  }

  // big distant pyramids (hero landmark at end)
  group = new T.Group(); root.add(group); batches = new Map()
  pyramid(path(700) - 18, -1.2, -735, 44, 28, 0xd2aa63)
  pyramid(path(700) + 10, -1.2, -760, 32, 21, 0xcfa45d)
  pyramid(path(700) + 34, -1.2, -748, 20, 13, 0xdab46f)
  sphinx(path(700) - 38, -1.2, -708, 1.2)
  flush()

  // Reference-inspired landmark billboard (from provided Pinterest reference)
  if (refTex) {
    const refMat = new T.MeshBasicMaterial({ map: refTex, transparent: true, toneMapped: false })
    materials.add(refMat)
    const refPlane = new T.PlaneGeometry(1, 1)
    geos.add(refPlane)
    const ref = new T.Mesh(refPlane, refMat)
    ref.position.set(path(680), 16, -718)
    ref.scale.set(52, 34, 1)
    root.add(ref)
    const ref2 = new T.Mesh(refPlane, refMat)
    ref2.position.set(path(360) + 34, 12, -365)
    ref2.scale.set(34, 22, 1)
    ref2.rotation.y = -0.35
    root.add(ref2)
  }

  for (let j = 0; j < 18; j++) {
    group = new T.Group(); root.add(group); chunks.push(group); batches = new Map()
    let d0 = 40 * j
    for (let p of platforms.slice(2 * j, 2 * j + 2)) {
      let z = -(p.end + p.start) / 2, l = p.end - p.start, x = p.x
      shape(cube, 0xc9985f, x, -0.87, z, 10.2, 1.55, l)
      shape(cube, 0xe8c98f, x, -0.105, z, 10.2, 0.21, l)
      for (let sgn of [-1, 1]) {
        for (let i = 0; i < 12; i++) {
          let zz = z + l * ((i + .5) / 12 - .5), xx = x + sgn * 4.92
          shape(cube, [0xe2be7a, 0xf4d89f, 0xd19a5f, 0xf0cb86][i % 4], xx, .03, zz, .35, .15, l / 12)
          shape(stone, rocks[i % 4], xx + sgn * .44, -0.84, zz, .53 + rand(), .62 + rand() * .48, 1.28, rand())
          if (i % 3 === 0) for (let k = 0; k < 8; k++) shape(leaf, greens[k % 4], xx - sgn * .51, 0, zz, .54, .69, .62, k * 2.4, .36)
        }
        if ((j < 4 || j > 8) && rand() > 0.35) palm(x + sgn * 4.27, 0, z + rand() * 4, 4 + rand() * 2)
        for (let i = 0; i < 2; i++) shape(cube, 0xf6e2b8, x + sgn * 4.55, .012, z + (i ? 1 : -1) * (l / 2 - .2), .38, .02, .38, 0, PI / 4)
      }
      for (let i = 0; i < 70; i++) shape(cube, i % 2 ? 0xe6c686 : 0xf2d79a, x + rand() * 9, .007, z + (rand() - .5) * l, .06 + rand() * .22, .006, .045, rand() * 3)
      for (let i of [-1, 1]) {
        shape(cube, 0xf6e7c8, x, .012, z + i * (l / 2 - .22), 9, .014, .16)
        shape(cube, 0xb97a45, x, .012, z + i * (l / 2 - .075), 9.65, .012, .14)
      }
    }
    // scenery around path
    for (let sgn of [-1, 1]) {
      const near = j < 5 ? 1 : j < 9 ? 0 : j < 14 ? -1 : 0
      let x = sgn * (sgn === near ? 18 : 40), z = -d0 - 24
      for (let i = 0; i < 14; i++) shape(stone, rocks[i % 4], x + sgn * rand() * 6, -1, z + rand() * 40 - 20, 4 + rand() * 3, 1 + rand() * 3, 5, rand())
      if (sgn === near) {
        if (j % 3 === 0) pyramid(x + sgn * 6, -1.2, z, 10 + rand() * 5, 7 + rand() * 4, 0xd6ad67)
        if (j % 4 === 1) sphinx(x + sgn * 4, -1.2, z + 6, 0.7)
        for (let i = 0; i < 4; i++) palm(x - sgn * 3, .13, z + i * 6 - 12, 5 + rand() * 3)
      } else {
        shape(stone, 0xd3a86a, x + sgn * 10, -1, z, 16, 7 + rand() * 7, 28)
        if (j % 2 === 0) pyramid(x + sgn * 14, -1.2, z + 5, 16 + rand() * 8, 10 + rand() * 6, 0xcca15d)
        for (let i = 0; i < 3; i++) palm(x - sgn * 3, .13, z + i * 8 - 12, 5 + rand() * 3)
      }
    }
    flush()
  }

  function update(distance, time) {
    for (let o of moving) { o.group.position.y = .072 * sin(time * 1.8 + o.d); o.group.position.x = 2 * sin(time * .21 + o.d) }
    clock.value = time; sky.position.z = -distance
    for (let j = 0; j < chunks.length; j++) chunks[j].visible = j * 40 < distance + 150 && j * 40 > distance - 65
  }
  update(0, 0)
  return { root, update, dispose() { root.removeFromParent(); root.traverse(o => { if (o.isInstancedMesh) o.dispose() }); for (let m of materials) m.dispose(); for (let g of geos) g.dispose(); if (refTex) refTex.dispose(); [scene.background, scene.fog] = old } }
}

const key = 'runningClouds.chapter3.cairo'
let sessionOpen = false
export function onCairoVictory() { sessionOpen = true; try { localStorage.setItem(key, '1') } catch {} }
export function isCairoUnlocked() { try { return sessionOpen || localStorage.getItem(key) === '1' } catch { return sessionOpen } }
export function newCairoRun() {
  const collected = new Set()
  return {
    collect(id) { if (!Number.isInteger(id) || id < 0 || id >= motes.length || collected.has(id)) return false; collected.add(id); return true },
    get score() { return collected.size },
    has(id) { return collected.has(id) },
    finished(x, d) { return d >= length && floorAt(x, d) !== null }
  }
}
